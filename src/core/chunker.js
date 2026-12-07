// src/core/chunker.js
const path = require("path");
const jsParser = require("../parsers/js.parser");
const htmlParser = require("../parsers/html.parser");
const { maskSecrets } = require("../utils/secrets");
const defaults = require("../config/defaults");

// À incrémenter quand le découpage change : le cache est alors invalidé
const CHUNKER_VERSION = 1;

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

/**
 * Découpe un fichier en chunks prêts à vectoriser.
 * Ordre : parse → masquage des secrets → ids.
 * embedText (vectorisé) = en-tête « chemin · type nom » + code ; seul `code` est stocké.
 * @param {{ rel: string, content: string }} file rel = chemin POSIX relatif à la racine du projet
 */
function chunkFile(file, { config = defaults } = {}) {
    const extension = path.extname(file.rel);
    const parser = PARSERS[extension];
    if (!parser) return [];

    const name = path.posix.basename(file.rel);
    const raw = parser({ name, path: file.rel, extension, content: file.content }, config);

    return raw.map((chunk, index) => {
        const { maskedCode } = maskSecrets(chunk.code);
        return {
            id: `${file.rel}#${index}`,
            name: chunk.name,
            type: chunk.type,
            file: name,
            path: file.rel,
            startLine: chunk.startLine || 0,
            endLine: chunk.endLine || 0,
            code: maskedCode,
            embedText: `// ${file.rel} · ${chunk.type} ${chunk.name}\n${maskedCode}`,
        };
    });
}

module.exports = {
    chunkFile,
    CHUNKER_VERSION,
    // Source unique des extensions gérées : le scanner ne cherche que celles-ci
    SUPPORTED_EXTENSIONS: Object.keys(PARSERS),
};
