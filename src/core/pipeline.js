// src/core/pipeline.js
// scan : fichiers → chunks → vecteurs (modèle local) → export.
const fs = require("fs");
const path = require("path");
const { loadConfig } = require("../config/load");
const { scanFiles, resolveScopes, isUnder } = require("./scanner");
const { chunkFile, CHUNKER_VERSION } = require("./chunker");
const { getEmbedder } = require("./embedder");
const { loadCache, saveCache, calculateHash } = require("../utils/cache");
const { MASK_VERSION } = require("../utils/secrets");
const { consoleLogger } = require("../utils/logger");

function readSource(file, config, logger) {
    const maxKB = config.maxFileSizeKB || 512;
    const { size } = fs.statSync(file.abs);
    if (size > maxKB * 1024) {
        logger.warn(`Fichier ignoré (${Math.round(size / 1024)} Ko > ${maxKB} Ko) : ${file.rel}`);
        return null;
    }
    return fs.readFileSync(file.abs, "utf8");
}

// Une ligne de progression tous les 10 %
function progressLogger(logger) {
    let nextStep = 0;
    return (done, total) => {
        const percent = Math.floor((done / total) * 100);
        if (percent >= nextStep || done === total) {
            logger.info(`Vectorisation : ${done}/${total} chunks`);
            nextStep = percent + 10;
        }
    };
}

function toRecords(files) {
    return Object.keys(files).sort().flatMap((rel) =>
        files[rel].chunks.map((chunk) => ({ ...chunk, scope: files[rel].scope })));
}

function defaultSinks(root, options) {
    return [
        {
            name: "JSON",
            save: (records) => require("../exporters/json.exporter")(records, path.resolve(root, options.output || "codetovecto-output.json")),
        },
        {
            name: "LanceDB",
            save: (records) => require("../exporters/lancedb.exporter")(records, path.resolve(root, options.lancedb || "codetovecto-lancedb")),
        },
    ];
}

/**
 * @param {object} options
 * @param {string} [options.root] racine du projet (défaut : dossier courant)
 * @param {object} [options.config] config déjà chargée (sinon lue depuis root)
 * @param {object} [options.flags] { frontend, backend } : scopes à scanner (défaut : tous)
 * @param {boolean} [options.force] ignorer le cache
 * @param {object} [options.embedder] embedder déjà prêt (tests)
 * @param {Array<{name, save}>} [options.sinks] destinations de l'export (tests)
 * @returns {Promise<{ records: number, files: number, embedded: number, reused: number, failed: string[] }>}
 */
async function scan(options = {}) {
    const root = path.resolve(options.root || process.cwd());
    const logger = options.logger || consoleLogger;
    const config = options.config || loadConfig(root).config;

    // 1. Modèle local, chargé une seule fois
    const embedder = options.embedder || await getEmbedder(config.embedding, {
        logger,
        maxTokens: config.maxTokensPerChunk,
        cacheDir: config.modelsDir,
    });
    const fingerprint = {
        model: embedder.model,
        chunker: {
            version: CHUNKER_VERSION,
            maxTokens: embedder.maxTokens,
            minLines: config.minLines,
            minCharacters: config.minCharacters,
            overlapLines: config.overlapLines,
            mask: MASK_VERSION,
        },
    };

    // 2. Cache : jeté si le modèle ou le découpage a changé
    const cache = loadCache(root, fingerprint, { force: options.force });
    if (cache.reset) logger.warn(`Cache vidé (${cache.reason}) : tout sera revectorisé.`);

    // 3. Fichiers à scanner
    const { scopes } = resolveScopes(config, options.flags || {});
    const scanned = new Set(scopes.map((s) => s.scope));
    const files = scanFiles({ root, scopes, config, logger });
    logger.info(`${files.length} fichiers trouvés (${[...scanned].join(" + ") || "aucun dossier configuré"})`);

    // 4. Découpage des fichiers nouveaux ou modifiés
    const nextFiles = {};
    const pending = [];
    let reused = 0;

    for (const file of files) {
        const content = readSource(file, config, logger);
        if (content === null) continue;

        const hash = calculateHash(content);
        const cached = cache.files[file.rel];
        if (cached && cached.hash === hash) {
            nextFiles[file.rel] = { ...cached, scope: file.scope };
            reused++;
            continue;
        }

        const chunks = chunkFile({ rel: file.rel, content }, {
            config,
            countTokens: embedder.countTokens,
            maxTokens: embedder.maxTokens,
            logger,
        });
        if (chunks.length === 0) {
            nextFiles[file.rel] = { hash, scope: file.scope, chunks: [] };
        } else {
            pending.push({ file, hash, chunks });
        }
    }

    // 5. Vectorisation : tous les chunks en une passe, par lots
    const texts = pending.flatMap((p) => p.chunks.map((c) => c.embedText));
    const failed = [];
    let embedded = 0;

    if (texts.length > 0) {
        logger.info(`${texts.length} chunks à vectoriser (${pending.length} fichiers nouveaux ou modifiés)`);
        const { vectors } = await embedder.embedDocuments(texts, { onProgress: progressLogger(logger) });
        embedded = vectors.filter(Boolean).length;

        let offset = 0;
        for (const { file, hash, chunks } of pending) {
            const fileVectors = vectors.slice(offset, offset + chunks.length);
            offset += chunks.length;

            // Un fichier n'entre dans le cache que si TOUS ses chunks sont vectorisés
            if (fileVectors.every(Boolean)) {
                nextFiles[file.rel] = {
                    hash,
                    scope: file.scope,
                    chunks: chunks.map(({ embedText, ...chunk }, i) => ({ ...chunk, vector: fileVectors[i] })),
                };
            } else {
                failed.push(file.rel);
                // On garde l'ancienne version : son hash diffère, le fichier sera retenté au prochain scan
                if (cache.files[file.rel]) nextFiles[file.rel] = cache.files[file.rel];
            }
        }
    }

    // 6. Scopes non scannés cette fois (ex. backend pendant un scan --frontend) : conservés
    for (const [rel, entry] of Object.entries(cache.files)) {
        if (nextFiles[rel] || scanned.has(entry.scope)) continue;
        const folder = config[entry.scope];
        if (typeof folder === "string" && folder.trim() && isUnder(rel, root, folder)) {
            nextFiles[rel] = entry;
        }
    }

    try {
        saveCache(root, fingerprint, nextFiles);
    } catch (err) {
        logger.warn(`Cache non sauvegardé : ${err.message}`);
    }

    // 7. Export : TOUT le cache, pas seulement les fichiers scannés à l'instant
    const records = toRecords(nextFiles);
    const sinks = options.sinks || defaultSinks(root, options);
    for (const sink of sinks) {
        await sink.save(records);
        if (sink.name) logger.info(`Export ${sink.name} : ${records.length} chunks`);
    }

    const fileCount = Object.keys(nextFiles).length;
    logger.info(`Terminé : ${records.length} chunks, ${fileCount} fichiers (${embedded} chunks vectorisés, ${reused} fichiers inchangés)`);
    if (failed.length > 0) {
        logger.error(`${failed.length} fichier(s) non vectorisé(s), retentés au prochain scan : ${failed.join(", ")}`);
    }

    return { records: records.length, files: fileCount, embedded, reused, failed };
}

module.exports = { scan };
