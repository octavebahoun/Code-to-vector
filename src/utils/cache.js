// src/utils/cache.js
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const CACHE_FILE = ".codetovecto-cache.json";

function cachePath(root) {
    return path.join(root, CACHE_FILE);
}

function loadCache(root) {
    const file = cachePath(root);
    if (fs.existsSync(file)) {
        try {
            return JSON.parse(fs.readFileSync(file, "utf8"));
        } catch (e) {
            // Si le cache est corrompu ou illisible, on repart à vide
        }
    }
    return {};
}

function saveCache(root, cacheData) {
    try {
        fs.writeFileSync(cachePath(root), JSON.stringify(cacheData, null, 2), "utf8");
    } catch (e) {
        // Ignorer les erreurs d'écriture silencieusement
    }
}

function calculateHash(content) {
    return crypto.createHash("md5").update(content || "").digest("hex");
}

module.exports = {
    loadCache,
    saveCache,
    calculateHash,
    CACHE_FILE,
};
