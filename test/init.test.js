// test/init.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const init = require("../src/init");
const { loadConfig } = require("../src/config/load");
const { tmpProject, memoryLogger } = require("./helpers");

const TEMPLATES = path.join(__dirname, "..", "templates");
const ls = (root) => fs.readdirSync(root).sort();

test("projet CommonJS : config et exemple en .js, config lue correctement", () => {
    const root = tmpProject({ "package.json": JSON.stringify({ name: "app" }) });
    const { created } = init({ root, logger: memoryLogger() });
    assert.deepEqual(created, ["codetovecto.config.js", "codetovecto-exemple.js"]);
    const { config, empty } = loadConfig(root);
    assert.equal(empty, false);
    assert.equal(config.db, "json");
    assert.equal(config.embedding.model, "Xenova/all-MiniLM-L6-v2");
    assert.equal(config.frontend, "./src");
});

test("projet \"type\": \"module\" : fichiers .cjs, et la config n'est pas lue vide", () => {
    const root = tmpProject({ "package.json": JSON.stringify({ name: "app", type: "module" }) });
    init({ root, logger: memoryLogger() });
    assert.deepEqual(ls(root), ["codetovecto-exemple.cjs", "codetovecto.config.cjs", "package.json"]);
    const { config, empty } = loadConfig(root);
    assert.equal(empty, false);
    assert.equal(config.db, "json");
});

test("config existante jamais écrasée, même avec --force ; l'exemple n'est régénéré qu'avec --force", () => {
    const root = tmpProject({ "codetovecto.config.js": "module.exports = { frontend: './app' };", "codetovecto-exemple.js": "// modifié" });
    const first = init({ root, logger: memoryLogger() });
    assert.deepEqual(first.created, []);
    assert.equal(fs.readFileSync(path.join(root, "codetovecto-exemple.js"), "utf8"), "// modifié");

    const forced = init({ root, force: true, logger: memoryLogger() });
    assert.deepEqual(forced.created, ["codetovecto-exemple.js"]);
    assert.equal(fs.readFileSync(path.join(root, "codetovecto.config.js"), "utf8"), "module.exports = { frontend: './app' };");
    assert.equal(fs.readFileSync(path.join(root, "codetovecto-exemple.js"), "utf8"), fs.readFileSync(path.join(TEMPLATES, "exemple.js"), "utf8"));
});

test("templates : syntaxe valide, plus aucune trace d'OpenRouter ni d'axios", () => {
    for (const file of ["codetovecto.config.js", "exemple.js"]) {
        execFileSync(process.execPath, ["--check", path.join(TEMPLATES, file)]);
        assert.doesNotMatch(fs.readFileSync(path.join(TEMPLATES, file), "utf8"), /openrouter|axios|dotenv/i);
    }
});

// L'exemple de bout en bout : vrai modèle, faux serveur compatible OpenAI
test("E2E : l'exemple interroge un serveur compatible OpenAI avec le contexte trouvé (CODETOVECTO_E2E=1)", { skip: !process.env.CODETOVECTO_E2E }, async () => {
    const root = tmpProject({
        "package.json": JSON.stringify({ name: "app" }),
        "codetovecto.config.js": "module.exports = { frontend: './src' };",
        "src/panier.js": [
            "export function calculerTotalPanier(articles) {",
            "    // Somme des prix des articles, quantité comprise",
            "    const total = articles.reduce((somme, a) => somme + a.prix * a.quantite, 0);",
            "    return Math.round(total * 100) / 100;",
            "}",
        ].join("\n"),
    });
    // codetovecto installé dans le projet de test : un lien vers ce dépôt
    fs.mkdirSync(path.join(root, "node_modules"));
    fs.symlinkSync(path.join(__dirname, ".."), path.join(root, "node_modules", "codetovecto"), "dir");
    init({ root, logger: memoryLogger() });
    const cli = path.join(__dirname, "..", "bin", "cli.js");
    assert.equal(spawnSync(process.execPath, [cli, "scan"], { cwd: root, encoding: "utf8" }).status, 0);

    // Sans LLM : les chunks trouvés sont affichés
    const env = { ...process.env, LLM_MODEL: "" };
    const offline = spawnSync(process.execPath, ["codetovecto-exemple.js", "comment est calculé le total du panier ?"], { cwd: root, encoding: "utf8", env });
    assert.equal(offline.status, 0, offline.stderr);
    assert.match(offline.stdout, /src\/panier\.js:1-5/);
    assert.match(offline.stdout, /Aucun LLM configuré/);

    // Avec un LLM : la question part avec le contexte, la réponse est affichée
    let received;
    const server = http.createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => { body += chunk; });
        req.on("end", () => {
            received = { url: req.url, auth: req.headers.authorization, body: JSON.parse(body) };
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ choices: [{ message: { content: "Réponse du faux LLM" } }] }));
        });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const online = await new Promise((resolve) => {
        const { execFile } = require("child_process");
        execFile(process.execPath, ["codetovecto-exemple.js", "comment est calculé le total ?"], {
            cwd: root,
            env: { ...process.env, LLM_MODEL: "modele-test", LLM_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, LLM_API_KEY: "cle-test" },
        }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
    });
    server.close();
    assert.equal(online.error, null, online.stderr);
    assert.match(online.stdout, /Réponse du faux LLM/);
    assert.equal(received.url, "/v1/chat/completions");
    assert.equal(received.auth, "Bearer cle-test");
    assert.equal(received.body.model, "modele-test");
    assert.match(received.body.messages[1].content, /calculerTotalPanier/);
});
