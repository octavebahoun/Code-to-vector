// test/helpers.js — utilitaires partagés par les tests (pas un fichier de test)
const fs = require("fs");
const os = require("os");
const path = require("path");

/** Crée un projet temporaire. files = { "chemin/relatif.js": "contenu" } */
function tmpProject(files = {}, prefix = "c2v-") {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    writeFiles(root, files);
    return root;
}

function writeFiles(root, files) {
    for (const [rel, content] of Object.entries(files)) {
        const abs = path.join(root, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, content);
    }
}

/** Logger muet qui garde les messages pour les assertions. */
function memoryLogger() {
    const messages = { info: [], warn: [], error: [] };
    return {
        messages,
        info: (msg) => messages.info.push(String(msg)),
        warn: (msg) => messages.warn.push(String(msg)),
        error: (msg) => messages.error.push(String(msg)),
    };
}

module.exports = { tmpProject, writeFiles, memoryLogger };
