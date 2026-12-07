// src/core/manifest.js
// codetovecto-index.json : ce que search() doit savoir pour interroger l'index sans relire la config.
// Écrit seulement après une sauvegarde réussie : si un scan échoue, l'index précédent et son manifeste restent cohérents.
const fs = require("fs");
const path = require("path");
const { writeFileAtomic } = require("../utils/files");

const MANIFEST_FILE = "codetovecto-index.json";
const MANIFEST_VERSION = 1;

/** @returns {object|null} null si le projet n'a jamais été indexé par codetovecto 3 */
function readManifest(root) {
    const file = path.join(root, MANIFEST_FILE);
    let raw;
    try {
        raw = fs.readFileSync(file, "utf8");
    } catch (err) {
        if (err.code === "ENOENT") return null;
        throw err;
    }
    let manifest;
    try {
        manifest = JSON.parse(raw);
    } catch {
        throw new Error(`${MANIFEST_FILE} est illisible : relance npx codetovecto scan`);
    }
    if (typeof manifest.version !== "number" || manifest.version > MANIFEST_VERSION) {
        throw new Error(`${MANIFEST_FILE} a été écrit par une version plus récente de codetovecto : mets le package à jour`);
    }
    return manifest;
}

function writeManifest(root, manifest) {
    writeFileAtomic(path.join(root, MANIFEST_FILE), JSON.stringify({ version: MANIFEST_VERSION, ...manifest }, null, 2) + "\n");
}

module.exports = { readManifest, writeManifest, MANIFEST_FILE, MANIFEST_VERSION };
