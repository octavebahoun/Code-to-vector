// src/core/chunker.js
const jsParser = require("../parsers/js.parser");
const htmlParser = require("../parsers/html.parser");
const logger = require("../utils/logger");
const defaults = require("../config/defaults");

const PARSERS = {
    ".js": jsParser,
    ".jsx": jsParser,
    ".mjs": jsParser,
    ".cjs": jsParser,
    ".ts": jsParser,
    ".tsx": jsParser,
    ".mts": jsParser,
    ".cts": jsParser,
    ".html": htmlParser,
};

// La config (defaults + utilisateur) est fournie par l'appelant : plus de lecture au chargement du module.
function chunk(fileObj, config = defaults) {
    const parser = PARSERS[fileObj.extension];

    if (!parser) {
        logger.warn("Pas de parser pour : " + fileObj.name);
        return [];
    }

    // On passe la config fusionnée au parser pour appliquer les filtres de taille
    const chunks = parser(fileObj, config);
    logger.info(chunks.length + " chunks extraits de : " + fileObj.name);
    return chunks;
}

module.exports = chunk;
// Source unique des extensions gérées : le scanner ne cherche que celles-ci
module.exports.SUPPORTED_EXTENSIONS = Object.keys(PARSERS);
