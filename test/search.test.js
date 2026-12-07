// test/search.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { scan } = require("../src/core/pipeline");
const search = require("../src/search");
const { readManifest, MANIFEST_FILE } = require("../src/core/manifest");
const { CACHE_FILE } = require("../src/utils/cache");
const defaults = require("../src/config/defaults");
const { tmpProject, memoryLogger } = require("./helpers");
const { fakeEmbedder, memoryAdapter } = require("./fakes");

const CONFIG = { ...defaults, frontend: "./src", backend: "./server" };

function fn(name) {
    return [
        `export function ${name}(entree) {`,
        "    const resultat = entree.map((valeur) => valeur * 2);",
        `    console.log("Traitement de la fonction ${name} terminé avec succès", resultat);`,
        "    return resultat;",
        "}",
    ].join("\n");
}

function project() {
    return tmpProject({ "src/a.js": fn("alpha"), "src/b.js": fn("beta"), "server/c.js": fn("gamma") });
}

const scanned = (root, options = {}) => scan({ root, config: CONFIG, embedder: fakeEmbedder(), logger: memoryLogger(), ...options });
const readIndex = (root) => JSON.parse(fs.readFileSync(path.join(root, "codetovecto-output.json"), "utf8"));

test("sans index : erreur CODETOVECTO_NO_INDEX qui dit de lancer scan", async () => {
    await assert.rejects(search("où est le cache ?", { root: tmpProject() }),
        (err) => err.code === "CODETOVECTO_NO_INDEX" && /npx codetovecto scan/.test(err.message));
});

test("restes d'un index 2.x : message dédié", async () => {
    const root = tmpProject({ "codetovecto-lancedb/chunks.lance/x": "", "codetovecto-output.json": "[]" });
    await assert.rejects(search("où est le cache ?", { root }), (err) => err.code === "CODETOVECTO_NO_INDEX" && /2\.x/.test(err.message));
});

test("le manifeste décrit l'index : base, emplacement, modèle, scopes, nombre de chunks", async () => {
    const root = project();
    await scanned(root);
    const manifest = readManifest(root);
    assert.equal(manifest.version, 1);
    assert.equal(manifest.db, "json");
    assert.deepEqual(manifest.target, { path: "codetovecto-output.json" });
    assert.equal(manifest.model.name, "fake-model");
    assert.equal(manifest.model.dims, 8);
    assert.equal(manifest.chunker.maxTokens, 256);
    assert.deepEqual(manifest.scopes, ["backend", "frontend"]);
    assert.equal(manifest.count, 3);
});

test("scan puis search : le plus proche d'abord, avec score et lignes", async () => {
    const root = project();
    await scanned(root);
    const target = readIndex(root).find((r) => r.path === "src/b.js");
    const embedder = { ...fakeEmbedder(), embedQuery: async () => target.embedding };

    const result = await search("que fait beta ?", { root, embedder, limit: 2 });
    assert.equal(result.question, "que fait beta ?");
    assert.equal(result.context.length, 2);
    const [first] = result.context;
    assert.equal(first.path, "src/b.js");
    assert.equal(first.name, "beta");
    assert.deepEqual([first.startLine, first.endLine], [1, 5]);
    assert.ok(first.score > 0.999);
});

test("search suit le modèle du manifeste, pas celui de la config", async () => {
    const root = project();
    await scanned(root);
    fs.writeFileSync(path.join(root, "codetovecto.config.js"), "module.exports = { frontend: './src', embedding: { model: 'autre/modele' } };");

    const result = await search("alpha", { root, embedder: fakeEmbedder() });
    assert.equal(result.context.length, 3);
    await assert.rejects(search("alpha", { root, embedder: fakeEmbedder({ name: "autre/modele" }) }), /construit avec fake-model/);
});

test("search n'écrit rien dans la console de l'application", async (t) => {
    const root = project();
    await scanned(root);
    const log = t.mock.method(console, "log");
    const error = t.mock.method(console, "error");
    await search("alpha", { root, embedder: fakeEmbedder() });
    assert.equal(log.mock.callCount() + error.mock.callCount(), 0);
});

test("sauvegarde en échec : le manifeste précédent est gardé, il décrit toujours l'index en place", async () => {
    const root = project();
    await scanned(root);
    const before = fs.readFileSync(path.join(root, MANIFEST_FILE), "utf8");
    const broken = { ...memoryAdapter(), save: async () => { throw new Error("disque plein"); } };
    await assert.rejects(scanned(root, { adapter: broken, force: true }), /disque plein/);
    assert.equal(fs.readFileSync(path.join(root, MANIFEST_FILE), "utf8"), before);
});

test("cache vidé puis scan --frontend : le backend est rescanné, il ne disparaît pas de l'index", async () => {
    const root = project();
    await scanned(root, { adapter: memoryAdapter() });
    fs.rmSync(path.join(root, CACHE_FILE));

    const sink = memoryAdapter();
    const logger = memoryLogger();
    await scan({ root, config: CONFIG, embedder: fakeEmbedder(), logger, adapter: sink, flags: { frontend: true } });
    assert.deepEqual([...new Set(sink.last.map((r) => r.path))].sort(), ["server/c.js", "src/a.js", "src/b.js"]);
    assert.ok(logger.messages.info.some((m) => /backend rescanné/.test(m)));
});

// Avec le vrai modèle : la question en français retrouve la bonne fonction
test("E2E : scan puis search avec le vrai modèle (CODETOVECTO_E2E=1)", { skip: !process.env.CODETOVECTO_E2E }, async () => {
    const root = tmpProject({
        "src/panier.js": [
            "export function calculerTotalPanier(articles) {",
            "    // Somme des prix des articles, quantité comprise",
            "    const total = articles.reduce((somme, a) => somme + a.prix * a.quantite, 0);",
            "    return Math.round(total * 100) / 100;",
            "}",
        ].join("\n"),
        "src/auth.js": [
            "export async function connecterUtilisateur(email, motDePasse) {",
            "    // Vérifie le mot de passe puis ouvre une session",
            "    const utilisateur = await trouverParEmail(email);",
            "    if (!utilisateur || !(await verifier(motDePasse, utilisateur.hash))) throw new Error('Identifiants invalides');",
            "    return creerSession(utilisateur);",
            "}",
        ].join("\n"),
    });
    await scan({ root, config: { ...defaults, frontend: "./src" }, logger: memoryLogger() });
    const result = await search("comment l'utilisateur se connecte avec son mot de passe ?", { root, limit: 2 });
    assert.equal(result.context[0].name, "connecterUtilisateur");
});
