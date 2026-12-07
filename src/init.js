// src/init.js
// Génère la config et l'exemple d'intégration dans le projet.
// Projet en "type": "module" : fichiers .cjs, sinon require() lirait une config vide.
const fs = require("fs");
const path = require("path");
const { findConfigFile } = require("./config/load");
const { consoleLogger } = require("./utils/logger");

const TEMPLATES = path.join(__dirname, "..", "templates");

function isEsmProject(root) {
    try {
        return JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).type === "module";
    } catch {
        return false;
    }
}

/**
 * @param {{ root?: string, force?: boolean, logger?: object }} [options]
 *   force : régénère l'exemple ; la config n'est jamais écrasée
 * @returns {{ created: string[], kept: string[] }} noms des fichiers
 */
module.exports = function init({ root = process.cwd(), force = false, logger = consoleLogger } = {}) {
    const ext = isEsmProject(root) ? ".cjs" : ".js";
    const created = [];
    const kept = [];

    const existingConfig = findConfigFile(root);
    if (existingConfig) {
        kept.push(path.basename(existingConfig));
        logger.warn(`${path.basename(existingConfig)} existe déjà : gardé tel quel`);
    } else {
        const name = `codetovecto.config${ext}`;
        fs.copyFileSync(path.join(TEMPLATES, "codetovecto.config.js"), path.join(root, name));
        created.push(name);
    }

    const example = `codetovecto-exemple${ext}`;
    if (fs.existsSync(path.join(root, example)) && !force) {
        kept.push(example);
        logger.warn(`${example} existe déjà : gardé (init --force pour le régénérer)`);
    } else {
        fs.copyFileSync(path.join(TEMPLATES, "exemple.js"), path.join(root, example));
        created.push(example);
    }

    for (const name of created) logger.info(`${name} créé`);
    logger.info("Ensuite : npx codetovecto scan, puis npx codetovecto search \"ta question\"");
    return { created, kept };
};
