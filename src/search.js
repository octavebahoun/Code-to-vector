// src/search.js
const path = require("path");
const { loadConfig } = require("./config/load");
const { getEmbedder } = require("./core/embedder");

/**
 * Cherche les chunks les plus proches d'une question.
 * @param {string} question
 * @param {{ root?: string, dbPath?: string, limit?: number }} [options]
 * @returns {Promise<{ question: string, context: Array<object> }>}
 */
module.exports = async function search(question, options = {}) {
    const root = path.resolve(options.root || process.cwd());
    const limit = options.limit || 5;
    const { config } = loadConfig(root);

    // 1. Vectoriser la question avec le même modèle local que l'indexation
    const embedder = await getEmbedder(config.embedding, { maxTokens: config.maxTokensPerChunk, cacheDir: config.modelsDir });
    const vector = await embedder.embedQuery(question);

    // 2. Chercher les chunks proches
    const lancedb = require("@lancedb/lancedb");
    const db = await lancedb.connect(path.resolve(root, options.dbPath || "codetovecto-lancedb"));
    const table = await db.openTable("chunks");
    let query = table.vectorSearch(vector);
    if (typeof query.distanceType === "function") query = query.distanceType("cosine");
    const rows = await query.limit(limit).toArray();

    // 3. Retourner un contexte exploitable
    return {
        question,
        context: rows.map((r) => ({
            file: r.file,
            path: r.path,
            type: r.type,
            name: r.name,
            code: r.code,
            scope: r.scope,
            startLine: r.startLine,
            endLine: r.endLine,
            score: 1 - r._distance,
        })),
    };
};
