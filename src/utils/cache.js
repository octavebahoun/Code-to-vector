// src/utils/cache.js
// Cache des chunks vectorisés : seuls les fichiers modifiés repassent par le modèle.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { writeFileAtomic } = require("./files");

const CACHE_FILE = ".codetovecto-cache.json";
const CACHE_VERSION = 2;

function cachePath(root) {
    return path.join(root, CACHE_FILE);
}

function calculateHash(content) {
    return crypto.createHash("md5").update(content || "").digest("hex");
}

// Sérialisation à clés triées : l'ordre des clés ne change pas l'empreinte
function stableStringify(value) {
    if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
    if (value && typeof value === "object") {
        return "{" + Object.keys(value).sort()
            .map((key) => JSON.stringify(key) + ":" + stableStringify(value[key]))
            .join(",") + "}";
    }
    return JSON.stringify(value === undefined ? null : value);
}

function sameFingerprint(a, b) {
    return stableStringify(a) === stableStringify(b);
}

/**
 * Charge le cache, en le jetant si besoin. Règles, dans l'ordre :
 *  1. absent ou illisible → vide
 *  2. format 2.x (pas de version) → jeté
 *  3. modèle différent → jeté (des vecteurs de modèles différents ne se comparent pas)
 *  4. découpage ou masquage différent → jeté
 *  5. --force → jeté
 * @param {{ model: object, chunker: object }} fingerprint
 * @returns {{ files: object, reset: boolean, reason: string|null }}
 */
function loadCache(root, fingerprint, { force = false } = {}) {
    const file = cachePath(root);
    if (!fs.existsSync(file)) return { files: {}, reset: false, reason: null };

    let data;
    try {
        data = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
        return { files: {}, reset: true, reason: "cache illisible" };
    }

    if (!data || data.version !== CACHE_VERSION || !data.files || !data.fingerprint) {
        return { files: {}, reset: true, reason: "ancien format de cache (2.x)" };
    }
    if (!sameFingerprint(data.fingerprint.model, fingerprint.model)) {
        return { files: {}, reset: true, reason: "modèle d'embedding différent" };
    }
    if (!sameFingerprint(data.fingerprint.chunker, fingerprint.chunker)) {
        return { files: {}, reset: true, reason: "réglages de découpage ou de masquage différents" };
    }
    if (force) {
        return { files: {}, reset: true, reason: "option --force" };
    }
    return { files: data.files, reset: false, reason: null };
}

function saveCache(root, fingerprint, files) {
    writeFileAtomic(cachePath(root), JSON.stringify({ version: CACHE_VERSION, fingerprint, files }));
}

module.exports = {
    loadCache,
    saveCache,
    calculateHash,
    sameFingerprint,
    CACHE_FILE,
    CACHE_VERSION,
};
