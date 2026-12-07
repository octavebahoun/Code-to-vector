// test/pipeline.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { scan } = require("../src/core/pipeline");
const defaults = require("../src/config/defaults");
const { tmpProject, writeFiles, memoryLogger } = require("./helpers");
const { fakeEmbedder, memoryAdapter } = require("./fakes");

const CONFIG = { ...defaults, frontend: "./src", backend: "./server" };

// Fonction assez longue pour devenir un chunk (≥ 5 lignes, ≥ 120 caractères)
function fn(name, extra = "") {
    return [
        `export function ${name}(entree) {`,
        "    const resultat = entree.map((valeur) => valeur * 2);",
        `    console.log("Traitement de la fonction ${name} terminé avec succès", resultat);`,
        `    ${extra}`,
        "    return resultat;",
        "}",
    ].join("\n");
}

function project() {
    return tmpProject({
        "src/a.js": fn("alpha"),
        "src/b.js": fn("beta"),
        "server/c.js": fn("gamma"),
    });
}

async function run(root, { embedder = fakeEmbedder(), flags, sink = memoryAdapter(), logger = memoryLogger(), force } = {}) {
    const result = await scan({ root, config: CONFIG, embedder, flags, adapter: sink, logger, force });
    return { result, embedder, sink, logger };
}

const paths = (records) => [...new Set(records.map((r) => r.path))].sort();
const embeddedTexts = (embedder) => embedder.calls.flat();

test("1er scan : tout est vectorisé ; 2e scan : rien ne l'est", async () => {
    const root = project();
    const first = await run(root);
    assert.equal(embeddedTexts(first.embedder).length, 3);
    assert.deepEqual(paths(first.sink.last), ["server/c.js", "src/a.js", "src/b.js"]);

    const second = await run(root);
    assert.equal(embeddedTexts(second.embedder).length, 0);
    assert.equal(second.result.reused, 3);
    assert.equal(second.sink.last.length, 3);
});

test("un fichier modifié : lui seul est revectorisé", async () => {
    const root = project();
    await run(root);
    writeFiles(root, { "src/a.js": fn("alpha", "// modifié") });
    const { embedder } = await run(root);
    const texts = embeddedTexts(embedder);
    assert.equal(texts.length, 1);
    assert.match(texts[0], /alpha/);
});

test("scan --frontend : les chunks du backend restent dans l'export", async () => {
    const root = project();
    await run(root);
    const { sink } = await run(root, { flags: { frontend: true } });
    assert.deepEqual(paths(sink.last), ["server/c.js", "src/a.js", "src/b.js"]);
});

test("fichier en échec : absent du cache, retenté au scan suivant, signalé", async () => {
    const root = project();
    writeFiles(root, { "src/bad.js": fn("cassee", "// FAIL_EMBED") });
    const first = await run(root);
    assert.deepEqual(first.result.failed, ["src/bad.js"]);
    assert.ok(!paths(first.sink.last).includes("src/bad.js"));

    const second = await run(root);
    assert.ok(embeddedTexts(second.embedder).some((t) => t.includes("FAIL_EMBED")), "le fichier n'a pas été retenté");
    assert.deepEqual(second.result.failed, ["src/bad.js"]);
});

test("modèle changé : le cache est vidé et tout est revectorisé", async () => {
    const root = project();
    await run(root, { embedder: fakeEmbedder({ name: "modele-1" }) });
    const { embedder, logger } = await run(root, { embedder: fakeEmbedder({ name: "modele-2" }) });
    assert.equal(embeddedTexts(embedder).length, 3);
    assert.ok(logger.messages.warn.some((m) => /modèle/.test(m)));
});

test("fichier supprimé : ses chunks disparaissent", async () => {
    const root = project();
    await run(root);
    fs.rmSync(path.join(root, "src/b.js"));
    const { sink } = await run(root);
    assert.deepEqual(paths(sink.last), ["server/c.js", "src/a.js"]);
});

test("records : id stable, chemin relatif, lignes, scope, vecteur", async () => {
    const root = project();
    const { sink } = await run(root);
    const record = sink.last.find((r) => r.path === "src/a.js");
    assert.equal(record.id, "src/a.js#0");
    assert.equal(record.file, "a.js");
    assert.equal(record.scope, "frontend");
    assert.equal(record.startLine, 1);
    assert.equal(record.endLine, 6);
    assert.equal(record.vector.length, 8);
    assert.equal(record.embedText, undefined);
});

test("les secrets sont masqués avant la vectorisation", async () => {
    const root = project();
    writeFiles(root, { "src/secret.js": fn("connecter", 'const apiKey = "abcdEFGH1234ijklMNOP";') });
    const { embedder, sink } = await run(root);
    assert.ok(!embeddedTexts(embedder).some((t) => t.includes("abcdEFGH1234ijklMNOP")));
    assert.match(sink.last.find((r) => r.path === "src/secret.js").code, /\[MASKED_SECRET\]/);
});

test("base : driver absent → erreur claire AVANT de charger le modèle et de vectoriser", async () => {
    const root = project();
    const embedder = fakeEmbedder();
    const adapter = { ...memoryAdapter(), name: "fantome", driver: "codetovecto-driver-qui-n-existe-pas" };
    await assert.rejects(
        scan({ root, config: CONFIG, embedder, adapter, logger: memoryLogger() }),
        (err) => err.code === "CODETOVECTO_MISSING_DRIVER" && /npm i codetovecto-driver-qui-n-existe-pas/.test(err.message),
    );
    assert.equal(embedder.calls.length, 0);
});

test("base : serveur injoignable → échec AVANT de vectoriser", async () => {
    const root = project();
    const embedder = fakeEmbedder();
    const adapter = { ...memoryAdapter(), ping: async () => { throw new Error("serveur arrêté"); } };
    await assert.rejects(scan({ root, config: CONFIG, embedder, adapter, logger: memoryLogger() }), /serveur arrêté/);
    assert.equal(embedder.calls.length, 0);
});

test("base : --db, puis config.db, puis json par défaut ; base inconnue refusée", async () => {
    const root = project();
    const embedder = fakeEmbedder();
    const logger = memoryLogger();
    const result = await scan({ root, config: CONFIG, embedder, logger });
    assert.equal(result.db, "json");
    assert.ok(fs.existsSync(path.join(root, "codetovecto-output.json")));

    await assert.rejects(scan({ root, config: { ...CONFIG, db: "mongo" }, embedder, logger }), /Base inconnue « mongo »/);
    await assert.rejects(scan({ root, config: { ...CONFIG, db: "json" }, db: "mongo", embedder, logger }), /Base inconnue « mongo »/);
});
