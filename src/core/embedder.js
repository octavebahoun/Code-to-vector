// src/core/embedder.js
// Embeddings 100 % locaux avec Transformers.js : aucun appel réseau après le premier téléchargement du modèle.
const fs = require("fs");
const os = require("os");
const path = require("path");

const DEFAULT_MODEL = "Xenova/all-MiniLM-L6-v2";
const BATCH_SIZE = 32;

/** Dossier des modèles téléchargés : hors de node_modules, que `npm ci` efface. */
function modelsDir(options = {}) {
    return options.cacheDir
        || process.env.CODETOVECTO_MODELS_DIR
        || path.join(os.homedir(), ".cache", "codetovecto", "models");
}

/** Description du modèle, stockée dans le cache et le manifeste (les dimensions sont ajoutées au chargement). */
function describeModel(embedding = {}) {
    return {
        name: embedding.model || DEFAULT_MODEL,
        dtype: embedding.dtype || "fp32",
        pooling: embedding.pooling || "mean",
        normalize: embedding.normalize !== false,
        queryPrefix: embedding.queryPrefix || "",
        documentPrefix: embedding.documentPrefix || "",
    };
}

// 6 décimales suffisent pour la similarité cosinus et divisent par deux la taille des fichiers
function roundVector(vector) {
    return vector.map((value) => Math.round(value * 1e6) / 1e6);
}

/**
 * Vectorise par lots, du texte le plus court au plus long (moins de padding), puis remet l'ordre d'origine.
 * Un lot qui échoue est retenté élément par élément : une entrée fautive n'invalide pas les autres.
 * @returns {Promise<{ vectors: Array<number[]|null>, failed: Array<{index: number, error: string}> }>}
 */
async function embedInBatches(texts, runBatch, { batchSize = BATCH_SIZE, onProgress } = {}) {
    const vectors = new Array(texts.length).fill(null);
    const failed = [];
    const order = texts.map((_, index) => index).sort((a, b) => texts[a].length - texts[b].length);

    for (let start = 0; start < order.length; start += batchSize) {
        const batch = order.slice(start, start + batchSize);
        try {
            const result = await runBatch(batch.map((index) => texts[index]));
            batch.forEach((index, k) => {
                vectors[index] = result[k];
            });
        } catch (batchError) {
            for (const index of batch) {
                try {
                    vectors[index] = (await runBatch([texts[index]]))[0];
                } catch (itemError) {
                    failed.push({ index, error: itemError.message });
                }
            }
        }
        if (onProgress) onProgress(Math.min(start + batchSize, order.length), order.length);
    }

    return { vectors, failed };
}

async function createEmbedder(embeddingConfig, { logger, cacheDir, maxTokens } = {}) {
    const model = describeModel(embeddingConfig);
    // Chargé à la demande : `init`, `--help` et `--version` restent instantanés
    const transformers = require("@huggingface/transformers");
    transformers.env.cacheDir = modelsDir({ cacheDir });

    if (logger) logger.info(`Modèle d'embedding local : ${model.name}`);
    let extractor;
    try {
        extractor = await transformers.pipeline("feature-extraction", model.name, {
            dtype: model.dtype,
            progress_callback: (event) => {
                // Transformers.js annonce aussi « download » quand il lit son cache : on ne signale que les vrais téléchargements
                if (logger && event.status === "download" && !fs.existsSync(path.join(transformers.env.cacheDir, event.name, event.file))) {
                    logger.info(`Téléchargement du modèle (une seule fois) : ${event.file}`);
                }
            },
        });
    } catch (err) {
        throw new Error(`Impossible de charger le modèle "${model.name}" : ${err.message}`);
    }

    async function run(texts) {
        const output = await extractor(texts, { pooling: model.pooling, normalize: model.normalize });
        return output.tolist().map(roundVector);
    }

    const [probe] = await run(["codetovecto"]);
    const tokenizer = extractor.tokenizer;
    const modelMax = tokenizer.model_max_length > 0 && tokenizer.model_max_length < 100000
        ? tokenizer.model_max_length
        : 512;

    return {
        model: { ...model, dims: probe.length },
        // Au-delà, Transformers.js tronque sans prévenir : le découpage garantit qu'on reste dessous
        maxTokens: Math.min(maxTokens || 256, modelMax),
        countTokens: (text) => tokenizer.encode(text).length,
        embedDocuments: (texts, options) => embedInBatches(texts.map((text) => model.documentPrefix + text), run, options),
        embedQuery: async (text) => (await run([model.queryPrefix + text]))[0],
    };
}

const instances = new Map();

/** Un seul chargement du modèle par processus et par configuration. */
function getEmbedder(embeddingConfig = {}, options = {}) {
    const key = JSON.stringify([describeModel(embeddingConfig), modelsDir(options), options.maxTokens || null]);
    if (!instances.has(key)) {
        const promise = createEmbedder(embeddingConfig, options).catch((err) => {
            instances.delete(key);
            throw err;
        });
        instances.set(key, promise);
    }
    return instances.get(key);
}

module.exports = { getEmbedder, describeModel, embedInBatches, modelsDir, DEFAULT_MODEL };
