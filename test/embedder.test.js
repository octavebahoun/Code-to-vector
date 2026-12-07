// test/embedder.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { embedInBatches, getEmbedder, describeModel, DEFAULT_MODEL } = require("../src/core/embedder");

const TEXTS = ["ccc", "a", "eeeee", "bb", "dddd", "ffffff", "g"];

test("embedInBatches : l'ordre d'origine est restauré", async () => {
    const { vectors, failed } = await embedInBatches(TEXTS, async (batch) => batch.map((t) => [t.length]), { batchSize: 3 });
    assert.deepEqual(failed, []);
    assert.deepEqual(vectors.map((v) => v[0]), TEXTS.map((t) => t.length));
});

test("embedInBatches : lots de taille bornée, progression signalée", async () => {
    const sizes = [];
    const progress = [];
    await embedInBatches(TEXTS, async (batch) => {
        sizes.push(batch.length);
        return batch.map(() => [0]);
    }, { batchSize: 3, onProgress: (done, total) => progress.push([done, total]) });
    assert.deepEqual(sizes, [3, 3, 1]);
    assert.deepEqual(progress.at(-1), [7, 7]);
});

test("embedInBatches : une entrée fautive n'invalide pas son lot", async () => {
    const texts = ["ok1", "BOOM", "ok2", "ok3"];
    const { vectors, failed } = await embedInBatches(texts, async (batch) => {
        if (batch.some((t) => t.includes("BOOM"))) throw new Error("échec");
        return batch.map(() => [1]);
    }, { batchSize: 4 });
    assert.deepEqual(failed.map((f) => f.index), [1]);
    assert.equal(vectors[1], null);
    assert.deepEqual([vectors[0], vectors[2], vectors[3]], [[1], [1], [1]]);
});

test("describeModel : valeurs par défaut", () => {
    assert.deepEqual(describeModel(), {
        name: DEFAULT_MODEL, dtype: "fp32", pooling: "mean", normalize: true, queryPrefix: "", documentPrefix: "",
    });
    assert.equal(describeModel({ model: "x/y" }).name, "x/y");
});

// Test de bout en bout avec le vrai modèle (téléchargement ~90 Mo la première fois)
test("E2E : vrai modèle local (CODETOVECTO_E2E=1)", { skip: !process.env.CODETOVECTO_E2E }, async () => {
    const embedder = await getEmbedder({}, { maxTokens: 256 });
    assert.equal(embedder.model.dims, 384);
    assert.equal(embedder.maxTokens, 256);
    assert.ok(embedder.countTokens("function login(user) {}") > 2);

    const texts = Array.from({ length: 33 }, (_, i) => `function f${i}(a) { return a * ${i}; }`.repeat((i % 3) + 1));
    const { vectors, failed } = await embedder.embedDocuments(texts);
    assert.deepEqual(failed, []);
    for (const v of vectors) {
        assert.equal(v.length, 384);
        assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-3);
    }
    // Ordre conservé : le vecteur du lot correspond bien au texte vectorisé seul
    const alone = await embedder.embedQuery(texts[7]);
    const cosine = alone.reduce((sum, x, i) => sum + x * vectors[7][i], 0);
    assert.ok(cosine > 0.999, `cosinus ${cosine}`);
});
