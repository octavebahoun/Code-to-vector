// test/db.test.js — même contrat pour toutes les bases.
// json : toujours testé. lancedb et chroma : si leur driver est trouvé depuis le projet hôte.
// Les drivers étant des peerDependencies de ce package, on les installe dans un dossier à part :
//   cd /un/dossier && npm i @lancedb/lancedb chromadb
//   CODETOVECTO_TEST_DRIVERS=/un/dossier CODETOVECTO_CHROMA_URL=http://localhost:8765 npm test
// (serveur Chroma : npx chroma run --path ./data --port 8765, lancé depuis ce dossier)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { getAdapter, DB_NAMES } = require("../src/db");
const { loadDriver } = require("../src/db/driver");
const { fakeVector } = require("./fakes");
const { tmpProject } = require("./helpers");

function record(i, extra = {}) {
    return {
        id: `src/f${i}.js#0`,
        vector: fakeVector(`chunk ${i}`),
        name: `fonction${i}`,
        type: "function",
        file: `f${i}.js`,
        path: `src/f${i}.js`,
        scope: i % 2 ? "backend" : "frontend",
        startLine: i + 1,
        endLine: i + 10,
        code: `function fonction${i}() { return ${i}; }`,
        ...extra,
    };
}
const RECORDS = Array.from({ length: 6 }, (_, i) => record(i));

// Les projets de test sont créés dans le dossier hôte : les drivers y sont trouvés comme chez un utilisateur
const HOST = process.env.CODETOVECTO_TEST_DRIVERS;

function projectRoot(name) {
    if (!HOST) return tmpProject({}, `c2v-db-${name}-`);
    return fs.mkdtempSync(path.join(HOST, `c2v-db-${name}-`));
}

function skipReason(name) {
    const adapter = getAdapter(name);
    if (adapter.driver) {
        try {
            loadDriver(adapter.driver, { root: HOST || process.cwd() });
        } catch {
            return `driver ${adapter.driver} non installé`;
        }
    }
    if (name === "chroma" && !process.env.CODETOVECTO_CHROMA_URL) return "CODETOVECTO_CHROMA_URL non défini";
    return false;
}

function context(name) {
    const root = projectRoot(name);
    const adapter = getAdapter(name);
    const cli = { chromaUrl: process.env.CODETOVECTO_CHROMA_URL };
    const config = { chroma: { collection: `c2v-test-${process.pid}-${Date.now()}` } };
    return { adapter, ctx: { root, target: adapter.resolveTarget({ root, config, cli }), force: false } };
}

for (const name of DB_NAMES) {
    test(`${name} : contrat save / search`, { skip: skipReason(name) }, async (t) => {
        const { adapter, ctx } = context(name);

        await t.test("avant tout scan : erreur CODETOVECTO_NO_INDEX", async () => {
            await assert.rejects(adapter.search(RECORDS[0].vector, { ...ctx, limit: 3 }), (err) => err.code === "CODETOVECTO_NO_INDEX");
        });

        await t.test("save puis search : le plus proche d'abord, score cosinus, champs intacts", async () => {
            assert.deepEqual(await adapter.save(RECORDS, ctx), { count: RECORDS.length });
            const hits = await adapter.search(RECORDS[3].vector, { ...ctx, limit: 3 });
            assert.equal(hits.length, 3);
            const { vector, ...expected } = RECORDS[3];
            const { score, ...first } = hits[0];
            assert.deepEqual(first, expected);
            assert.ok(score > 0.999, `score ${score}`);
            for (let i = 1; i < hits.length; i++) assert.ok(hits[i - 1].score >= hits[i].score, "triés par score");
        });

        await t.test("un nouveau save remplace tout l'index", async () => {
            await adapter.save(RECORDS.slice(0, 2), ctx);
            const hits = await adapter.search(RECORDS[5].vector, { ...ctx, limit: 10 });
            assert.deepEqual(hits.map((h) => h.id).sort(), [RECORDS[0].id, RECORDS[1].id]);
        });

        await t.test("index vide : aucun résultat", async () => {
            assert.deepEqual(await adapter.save([], ctx), { count: 0 });
            assert.deepEqual(await adapter.search(RECORDS[0].vector, { ...ctx, limit: 3 }), []);
        });
    });
}

test("json : dimensions différentes → message clair", async () => {
    const { adapter, ctx } = context("json");
    await adapter.save(RECORDS, ctx);
    await assert.rejects(adapter.search([1, 0, 0], { ...ctx, limit: 3 }), /Dimensions différentes/);
});

test("driver absent : erreur qui dit quoi installer", () => {
    assert.throws(() => loadDriver("codetovecto-driver-qui-n-existe-pas", { db: "fantome" }),
        (err) => err.code === "CODETOVECTO_MISSING_DRIVER" && /npm i codetovecto-driver-qui-n-existe-pas/.test(err.message));
});

test("chroma : nom de collection propre au projet, adresse validée", () => {
    const chroma = getAdapter("chroma");
    assert.equal(chroma.defaultCollection("/home/x/Mon Projet!"), "codetovecto-mon-projet");
    assert.equal(chroma.defaultCollection("/"), "codetovecto-projet");
    assert.deepEqual(chroma.resolveTarget({ root: "/tmp/app", cli: { chromaUrl: "http://h:9000" } }), { url: "http://h:9000", collection: "codetovecto-app" });
    assert.throws(() => chroma.resolveTarget({ root: "/tmp/app", cli: { chromaUrl: "pas une url" } }), /Adresse Chroma invalide/);
});

test("base inconnue : refusée avec la liste des bases", () => {
    assert.throws(() => getAdapter("mongo"), /json, lancedb, chroma/);
});

test("chroma : ne remplace pas une collection qu'il n'a pas créée, sauf avec --force", { skip: skipReason("chroma") }, async () => {
    const { adapter, ctx } = context("chroma");
    const { ChromaClient } = loadDriver("chromadb", { root: ctx.root });
    const url = new URL(ctx.target.url);
    const client = new ChromaClient({ host: url.hostname, port: Number(url.port) });
    await client.createCollection({ name: ctx.target.collection, metadata: { proprietaire: "autre-app" }, embeddingFunction: null });

    await assert.rejects(adapter.save(RECORDS, ctx), /n'a pas été créée par codetovecto/);
    assert.deepEqual(await adapter.save(RECORDS, { ...ctx, force: true }), { count: RECORDS.length });
    const hits = await adapter.search(RECORDS[2].vector, { ...ctx, limit: 1 });
    assert.equal(hits[0].id, RECORDS[2].id);
    await client.deleteCollection({ name: ctx.target.collection });
});
