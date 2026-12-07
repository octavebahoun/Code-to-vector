// test/config.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { loadConfig } = require("../src/config/load");
const defaults = require("../src/config/defaults");

function tmpProject(files) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "c2v-config-"));
    for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(root, name), content);
    }
    return root;
}

test("sans fichier de config : file null + valeurs par défaut", () => {
    const { file, config, empty } = loadConfig(tmpProject({}));
    assert.equal(file, null);
    assert.equal(empty, false);
    assert.equal(config.minLines, defaults.minLines);
});

test("la config utilisateur est fusionnée avec les valeurs par défaut", () => {
    const root = tmpProject({ "codetovecto.config.js": 'module.exports = { frontend: "./web", minLines: 2 };' });
    const { file, config } = loadConfig(root);
    assert.equal(path.basename(file), "codetovecto.config.js");
    assert.equal(config.frontend, "./web");
    assert.equal(config.minLines, 2);
    assert.equal(config.minCharacters, defaults.minCharacters);
});

test(".cjs est prioritaire sur .js", () => {
    const root = tmpProject({
        "codetovecto.config.js": 'module.exports = { frontend: "js" };',
        "codetovecto.config.cjs": 'module.exports = { frontend: "cjs" };',
    });
    assert.equal(loadConfig(root).config.frontend, "cjs");
});

test("projet ESM + module.exports : la config est signalée vide", () => {
    const root = tmpProject({
        "package.json": '{ "type": "module" }',
        "codetovecto.config.js": 'module.exports = { frontend: "./src" };',
    });
    let result;
    try {
        result = loadConfig(root);
    } catch (err) {
        // Selon la version de Node, require() d'un ESM qui utilise module.exports peut aussi lever une erreur
        assert.match(err.message, /codetovecto\.config\.js/);
        return;
    }
    assert.equal(result.empty, true);
    assert.equal(result.config.frontend, undefined);
});

test("projet ESM + .cjs : la config est bien lue", () => {
    const root = tmpProject({
        "package.json": '{ "type": "module" }',
        "codetovecto.config.cjs": 'module.exports = { frontend: "./src" };',
    });
    const { config, empty } = loadConfig(root);
    assert.equal(empty, false);
    assert.equal(config.frontend, "./src");
});
