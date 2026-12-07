// test/scanner.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { scanFiles, resolveScopes, isUnder } = require("../src/core/scanner");
const defaults = require("../src/config/defaults");
const { tmpProject, memoryLogger } = require("./helpers");

const SAMPLE = "export const x = 1;\n";

function project() {
    return tmpProject({
        "src/a.ts": SAMPLE,
        "src/b.tsx": SAMPLE,
        "src/c.js": SAMPLE,
        "src/page.html": "<main></main>",
        "src/lib/d.mjs": SAMPLE,
        "src/vendor.min.js": SAMPLE,
        "src/types.d.ts": SAMPLE,
        "src/node_modules/pkg/index.js": SAMPLE,
        "src/style.css": "body {}",
        "src-old/e.js": SAMPLE,
        "server/f.js": SAMPLE,
    });
}

test("trouve .ts, .tsx, .js, .mjs et .html ; ignore min.js, .d.ts, node_modules", () => {
    const root = project();
    const files = scanFiles({ root, scopes: [{ scope: "frontend", folder: "./src" }], config: defaults });
    assert.deepEqual(files.map((f) => f.rel), ["src/a.ts", "src/b.tsx", "src/c.js", "src/lib/d.mjs", "src/page.html"]);
    assert.ok(files.every((f) => f.scope === "frontend"));
});

test("chemins relatifs au format POSIX, sans backslash", () => {
    const root = project();
    const files = scanFiles({ root, scopes: [{ scope: "frontend", folder: "src" }], config: defaults });
    assert.ok(files.every((f) => !f.rel.includes("\\")));
});

test("src ne contient pas src-old", () => {
    const root = project();
    const files = scanFiles({ root, scopes: [{ scope: "frontend", folder: "./src" }], config: defaults });
    assert.ok(!files.some((f) => f.rel.startsWith("src-old")));
    assert.equal(isUnder("src-old/e.js", root, "./src"), false);
    assert.equal(isUnder("src/a.ts", root, "./src"), true);
    assert.equal(isUnder("src", root, "src"), true);
});

test("dossiers imbriqués : le scope le plus profond l'emporte, sans doublon", () => {
    const root = tmpProject({ "src/a.js": SAMPLE, "src/server/b.js": SAMPLE });
    const files = scanFiles({
        root,
        scopes: [{ scope: "frontend", folder: "./src" }, { scope: "backend", folder: "./src/server" }],
        config: defaults,
    });
    assert.deepEqual(files.map((f) => [f.rel, f.scope]), [["src/a.js", "frontend"], ["src/server/b.js", "backend"]]);
});

test("dossier introuvable : avertissement, pas de crash", () => {
    const root = project();
    const logger = memoryLogger();
    const files = scanFiles({ root, scopes: [{ scope: "backend", folder: "./api" }], config: defaults, logger });
    assert.deepEqual(files, []);
    assert.match(logger.messages.warn[0], /introuvable/);
});

test("resolveScopes : backend non défini est ignoré sans flag, erreur avec --backend", () => {
    const config = { frontend: "./src" };
    assert.deepEqual(resolveScopes(config, {}), { scopes: [{ scope: "frontend", folder: "./src" }], skipped: ["backend"] });
    assert.throws(() => resolveScopes(config, { backend: true }), /backend/);
    assert.deepEqual(resolveScopes({ frontend: "a", backend: "b" }, { backend: true }).scopes, [{ scope: "backend", folder: "b" }]);
});

test("ignore personnalisé de la config", () => {
    const root = project();
    const files = scanFiles({
        root,
        scopes: [{ scope: "frontend", folder: "./src" }],
        config: { ...defaults, ignore: ["**/*.html"] },
    });
    assert.ok(!files.some((f) => f.rel.endsWith(".html")));
});
