// src/config/load.js
// Charge codetovecto.config.(c)js depuis la racine du projet et le fusionne avec les valeurs par défaut.
const fs = require("fs");
const path = require("path");
const defaults = require("./defaults");

// .cjs d'abord : c'est le seul format sûr dans un projet en "type": "module" (Vite, etc.)
const CONFIG_FILES = ["codetovecto.config.cjs", "codetovecto.config.js"];

function findConfigFile(root) {
    for (const name of CONFIG_FILES) {
        const file = path.join(root, name);
        if (fs.existsSync(file)) return file;
    }
    return null;
}

// Un fichier ESM chargé via require() renvoie son namespace : on récupère l'export par défaut.
function unwrapDefault(mod) {
    if (mod && typeof mod === "object" && "default" in mod) {
        const others = Object.keys(mod).filter((key) => key !== "default" && key !== "__esModule");
        if (others.length === 0) return mod.default;
    }
    return mod;
}

/**
 * @param {string} [root] racine du projet
 * @returns {{ file: string|null, config: object, empty: boolean }}
 *   empty = le fichier existe mais n'exporte rien (typiquement : module.exports dans un projet ESM)
 */
function loadConfig(root = process.cwd()) {
    const file = findConfigFile(root);
    if (!file) return { file: null, config: { ...defaults }, empty: false };

    delete require.cache[require.resolve(file)];
    let userConfig;
    try {
        userConfig = unwrapDefault(require(file));
    } catch (err) {
        throw new Error(`Impossible de lire ${path.basename(file)} : ${err.message}`);
    }

    const empty = !userConfig || typeof userConfig !== "object" || Object.keys(userConfig).length === 0;
    return { file, config: { ...defaults, ...(empty ? {} : userConfig) }, empty };
}

module.exports = { loadConfig, findConfigFile, CONFIG_FILES };
