// test/cache.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { loadCache, saveCache, CACHE_FILE } = require("../src/utils/cache");
const { tmpProject } = require("./helpers");

const FP = {
    model: { name: "m", dtype: "fp32", pooling: "mean", normalize: true, dims: 8 },
    chunker: { version: 1, maxTokens: 256, minLines: 5, minCharacters: 120, mask: 2 },
};
const FILES = { "src/a.js": { hash: "h", scope: "frontend", chunks: [] } };

test("absent : cache vide, sans reset", () => {
    assert.deepEqual(loadCache(tmpProject(), FP), { files: {}, reset: false, reason: null });
});

test("même empreinte : les fichiers sont gardés (ordre des clés indifférent)", () => {
    const root = tmpProject();
    saveCache(root, FP, FILES);
    const reordered = { chunker: { ...FP.chunker }, model: { dims: 8, normalize: true, pooling: "mean", dtype: "fp32", name: "m" } };
    const cache = loadCache(root, reordered);
    assert.equal(cache.reset, false);
    assert.deepEqual(cache.files, FILES);
});

test("illisible : jeté", () => {
    const root = tmpProject({ [CACHE_FILE]: "{ pas du json" });
    const cache = loadCache(root, FP);
    assert.equal(cache.reset, true);
    assert.deepEqual(cache.files, {});
});

test("format 2.x (sans version, chemins absolus) : jeté", () => {
    const root = tmpProject({ [CACHE_FILE]: JSON.stringify({ "/home/x/src/a.js": { hash: "h", chunks: [] } }) });
    const cache = loadCache(root, FP);
    assert.equal(cache.reset, true);
    assert.match(cache.reason, /2\.x/);
});

test("modèle différent : jeté", () => {
    const root = tmpProject();
    saveCache(root, FP, FILES);
    const cache = loadCache(root, { ...FP, model: { ...FP.model, name: "autre", dims: 384 } });
    assert.equal(cache.reset, true);
    assert.match(cache.reason, /modèle/);
});

test("découpage ou masquage différent : jeté", () => {
    const root = tmpProject();
    saveCache(root, FP, FILES);
    assert.equal(loadCache(root, { ...FP, chunker: { ...FP.chunker, maxTokens: 128 } }).reset, true);
    assert.equal(loadCache(root, { ...FP, chunker: { ...FP.chunker, mask: 3 } }).reset, true);
});

test("--force : jeté", () => {
    const root = tmpProject();
    saveCache(root, FP, FILES);
    const cache = loadCache(root, FP, { force: true });
    assert.equal(cache.reset, true);
    assert.deepEqual(cache.files, {});
});

test("écriture atomique : aucun fichier temporaire ne traîne", () => {
    const root = tmpProject();
    saveCache(root, FP, FILES);
    assert.deepEqual(fs.readdirSync(root), [CACHE_FILE]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, CACHE_FILE), "utf8")).version, 2);
});
