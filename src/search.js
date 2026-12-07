// src/search.js
const path = require("path");
const { loadConfig } = require("./config/load");
const { getEmbedder } = require("./core/embedder");
const { getAdapter, DEFAULT_DB } = require("./db");

/**
 * Cherche les chunks les plus proches d'une question, dans la base où le projet a été indexé.
 * @param {string} question
 * @param {{ root?: string, limit?: number, db?: string, dbPath?: string, chromaUrl?: string }} [options]
 * @returns {Promise<{ question: string, context: Array<object> }>}
 */
module.exports = async function search(question, options = {}) {
    const root = path.resolve(options.root || process.cwd());
    const limit = options.limit || 5;
    const { config } = loadConfig(root);

    const adapter = getAdapter(options.db || config.db || DEFAULT_DB);
    const target = adapter.resolveTarget({
        root,
        config,
        cli: { output: options.dbPath, lancedb: options.dbPath, chromaUrl: options.chromaUrl },
    });

    // Même modèle local que l'indexation
    const embedder = await getEmbedder(config.embedding, { maxTokens: config.maxTokensPerChunk, cacheDir: config.modelsDir });
    const vector = await embedder.embedQuery(question);

    return { question, context: await adapter.search(vector, { root, target, limit }) };
};
