// src/core/scanner.js
const fs = require("fs");
const path = require("path");
const { globSync } = require("glob");
const defaults = require("../config/defaults");
const { SUPPORTED_EXTENSIONS } = require("./chunker");

const SCOPES = ["frontend", "backend"];

function toPosix(p) {
    return p.split(path.sep).join("/");
}

/**
 * Dossiers à scanner selon les flags (--frontend, --backend) et la config.
 * Sans flag : tous les scopes définis dans la config.
 * @returns {{ scopes: Array<{scope: string, folder: string}>, skipped: string[] }}
 */
function resolveScopes(config, flags = {}) {
    const explicit = SCOPES.filter((scope) => flags[scope]);
    const wanted = explicit.length > 0 ? explicit : SCOPES;
    const scopes = [];
    const skipped = [];

    for (const scope of wanted) {
        const folder = config[scope];
        if (typeof folder === "string" && folder.trim()) {
            scopes.push({ scope, folder: folder.trim() });
        } else if (explicit.includes(scope)) {
            throw new Error(`--${scope} demandé, mais "${scope}" n'est pas défini dans codetovecto.config.js`);
        } else {
            skipped.push(scope);
        }
    }
    return { scopes, skipped };
}

function buildIgnore(config) {
    const dirs = (config.ignoreDirs || defaults.ignoreDirs).map((dir) => `**/${dir}/**`);
    const files = (config.ignoreFiles || defaults.ignoreFiles).map((file) => (file.includes("/") ? file : `**/${file}`));
    return [...dirs, ...files, ...(config.ignore || [])];
}

/**
 * Liste les fichiers à indexer.
 * Le motif glob reste relatif (option cwd) : pas de backslash Windows ni de caractère spécial du chemin dedans.
 * @returns {Array<{abs: string, rel: string, scope: string}>} rel = chemin relatif à root, au format POSIX
 */
function scanFiles({ root, scopes, config = defaults, logger }) {
    const exts = (config.extensions || defaults.extensions)
        .filter((ext) => SUPPORTED_EXTENSIONS.includes(ext))
        .map((ext) => ext.slice(1));
    if (exts.length === 0) return [];

    const pattern = exts.length === 1 ? `**/*.${exts[0]}` : `**/*.{${exts.join(",")}}`;
    const ignore = buildIgnore(config);
    const byRel = new Map();

    for (const { scope, folder } of scopes) {
        const absFolder = path.resolve(root, folder);
        if (!fs.existsSync(absFolder) || !fs.statSync(absFolder).isDirectory()) {
            if (logger) logger.warn(`Dossier ${scope} introuvable : ${folder}`);
            continue;
        }

        const found = globSync(pattern, { cwd: absFolder, ignore, nodir: true, posix: true });
        for (const relInFolder of found) {
            const abs = path.join(absFolder, relInFolder);
            const rel = toPosix(path.relative(root, abs));
            const previous = byRel.get(rel);
            // Dossiers imbriqués (ex. frontend ./src et backend ./src/server) : le plus profond l'emporte
            if (!previous || absFolder.length > previous.depth) {
                byRel.set(rel, { abs, rel, scope, depth: absFolder.length });
            }
        }
    }

    return [...byRel.values()]
        .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
        .map(({ abs, rel, scope }) => ({ abs, rel, scope }));
}

/** rel (chemin POSIX relatif à root) est-il dans folder ? Comparaison par segments : "src" ne contient pas "src-old". */
function isUnder(rel, root, folder) {
    const base = toPosix(path.relative(root, path.resolve(root, folder)));
    if (base === "") return true;
    return rel === base || rel.startsWith(base + "/");
}

module.exports = { scanFiles, resolveScopes, isUnder, toPosix, SCOPES };
