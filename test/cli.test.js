// test/cli.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const pkg = require("../package.json");
const { tmpProject } = require("./helpers");

const CLI = path.join(__dirname, "..", "bin", "cli.js");

test("--version affiche la version de package.json", () => {
    const out = execFileSync(process.execPath, [CLI, "--version"], { encoding: "utf8" });
    assert.equal(out.trim(), pkg.version);
});

test("require('codetovecto') n'exécute pas la CLI", () => {
    const script = `
        process.argv = [process.argv[0], "x", "scan"];
        const api = require(${JSON.stringify(path.join(__dirname, ".."))});
        console.log(typeof api, Object.keys(api).sort().join(","));
    `;
    const out = execFileSync(process.execPath, ["-e", script], { encoding: "utf8" });
    assert.equal(out.trim(), "object scan,search");
});

test("scan sans config : message clair et code de sortie 1", () => {
    const root = tmpProject();
    const result = spawnSync(process.execPath, [CLI, "scan"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stdout + result.stderr, /codetovecto init/);
});

test("scan --db inconnue : refusée avec la liste des bases", () => {
    const root = tmpProject({ "codetovecto.config.js": "module.exports = { frontend: './src' };" });
    const result = spawnSync(process.execPath, [CLI, "scan", "--db", "mongo"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /json, lancedb, chroma/);
});

test("search sans index : message clair et code de sortie 1", () => {
    const root = tmpProject();
    const result = spawnSync(process.execPath, [CLI, "search", "où est le cache ?"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /npx codetovecto scan/);
});

test("search --limit invalide : refusé", () => {
    const result = spawnSync(process.execPath, [CLI, "search", "q", "--limit", "zéro"], { cwd: tmpProject(), encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--limit/);
});
