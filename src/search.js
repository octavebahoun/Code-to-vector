// src/search.js
// Recherche dans l'index du projet. Tout vient du manifeste (base, emplacement, modèle) :
// la question est vectorisée avec le modèle qui a construit l'index, pas celui de la config.
// N'écrit rien dans la console de l'application, sauf avec verbose.
const fs = require("fs");
const path = require("path");
const { loadConfig } = require("./config/load");
const { getEmbedder } = require("./core/embedder");
const { readManifest, MANIFEST_FILE } = require("./core/manifest");
const { getAdapter } = require("./db");
const { IndexNotFoundError } = require("./db/errors");
const { consoleLogger } = require("./utils/logger");

// Restes d'un index codetovecto 2.x : il n'avait pas de manifeste
const LEGACY_FILES = ["codetovecto-lancedb", "codetovecto-output.json"];

function noIndex(root) {
    const err = new IndexNotFoundError(path.join(root, MANIFEST_FILE));
    if (LEGACY_FILES.some((file) => fs.existsSync(path.join(root, file)))) {
        err.message = "Cet index a été créé par codetovecto 2.x et n'est pas compatible avec la 3.0 : "
            + "relance npx codetovecto scan pour le reconstruire";
    } else {
        err.message = `Aucun index dans ${root} : lance d'abord npx codetovecto scan`;
    }
    return err;
}

// Dossier des modèles s'il est réglé dans la config ; une config absente ou cassée ne bloque pas la recherche
function configuredModelsDir(root) {
    try {
        return loadConfig(root).config.modelsDir;
    } catch {
        return undefined;
    }
}

/** Description du modèle (manifeste) → options de getEmbedder. */
function embeddingOptions(model) {
    return {
        model: model.name,
        dtype: model.dtype,
        pooling: model.pooling,
        normalize: model.normalize,
        queryPrefix: model.queryPrefix,
        documentPrefix: model.documentPrefix,
    };
}

/**
 * Cherche les chunks les plus proches d'une question.
 * @param {string} question
 * @param {object} [options]
 * @param {string} [options.root] racine du projet indexé (défaut : dossier courant)
 * @param {number} [options.limit] nombre de résultats (défaut : 5)
 * @param {boolean} [options.verbose] afficher le chargement du modèle
 * @returns {Promise<{ question: string, context: Array<{ id, name, type, file, path, scope, startLine, endLine, code, score }> }>}
 */
async function search(question, options = {}) {
    if (typeof question !== "string" || question.trim() === "") {
        throw new TypeError("search() attend une question (texte non vide)");
    }
    const root = path.resolve(options.root || process.cwd());
    const limit = options.limit || 5;

    const manifest = readManifest(root);
    if (!manifest) throw noIndex(root);
    const adapter = getAdapter(manifest.db);

    const embedder = options.embedder || await getEmbedder(embeddingOptions(manifest.model), {
        logger: options.verbose ? consoleLogger : undefined,
        maxTokens: manifest.chunker && manifest.chunker.maxTokens,
        cacheDir: options.modelsDir || configuredModelsDir(root),
    });
    if (embedder.model.name !== manifest.model.name || embedder.model.dims !== manifest.model.dims) {
        throw new Error(`L'index a été construit avec ${manifest.model.name} (${manifest.model.dims} dimensions), `
            + `pas avec ${embedder.model.name} (${embedder.model.dims}) : relance npx codetovecto scan`);
    }

    const vector = await embedder.embedQuery(question);
    const context = await adapter.search(vector, { root, target: manifest.target, limit });
    return { question, context };
}

module.exports = search;
