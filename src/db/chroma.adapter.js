// src/db/chroma.adapter.js
// Chroma : serveur à lancer à côté (npx chroma run --path ./codetovecto-chroma). Driver : npm i chromadb
// Les vecteurs sont fournis par codetovecto : la collection n'a pas de fonction d'embedding.
const path = require("path");
const { loadDriver } = require("./driver");
const { IndexNotFoundError } = require("./errors");
const { toHit } = require("./index");

const DRIVER = "chromadb";
const DEFAULT_URL = "http://localhost:8000";
// Marque les collections créées par codetovecto : on ne supprime jamais celle de quelqu'un d'autre sans --force
const MARKER = { generator: "codetovecto" };
const BATCH = 500;

/** Nom par défaut, propre au projet : codetovecto-<dossier> (règles de nommage de Chroma). */
function defaultCollection(root) {
    const base = path.basename(root).toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/\.{2,}/g, ".")
        .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
    return `codetovecto-${base || "projet"}`.slice(0, 63).replace(/[^a-z0-9]+$/, "");
}

function connect(root, target) {
    const { ChromaClient } = loadDriver(DRIVER, { root, db: "chroma" });
    const url = new URL(target.url);
    return new ChromaClient({
        host: url.hostname,
        port: Number(url.port) || (url.protocol === "https:" ? 443 : 80),
        ssl: url.protocol === "https:",
    });
}

async function findCollection(chroma, name) {
    try {
        return await chroma.getCollection({ name });
    } catch (err) {
        if (err && err.name === "ChromaNotFoundError") return null;
        throw err;
    }
}

const isOurs = (collection) => !!collection.metadata && collection.metadata.generator === MARKER.generator;

function refuse(name) {
    return new Error(`La collection Chroma « ${name} » existe déjà et n'a pas été créée par codetovecto. `
        + "Choisis un autre nom (chroma.collection dans la config) ou relance avec --force pour la remplacer.");
}

module.exports = {
    name: "chroma",
    driver: DRIVER,

    resolveTarget({ root = process.cwd(), config = {}, cli = {} } = {}) {
        const options = config.chroma || {};
        const url = cli.chromaUrl || options.url || process.env.CHROMA_URL || DEFAULT_URL;
        try {
            new URL(url);
        } catch {
            throw new Error(`Adresse Chroma invalide : ${url} (exemple : ${DEFAULT_URL})`);
        }
        return { url, collection: options.collection || defaultCollection(root) };
    },

    describe: (target) => `${target.url} · collection ${target.collection}`,

    async ping({ root, target }) {
        const chroma = connect(root, target);
        try {
            await chroma.heartbeat();
        } catch (err) {
            const detail = err && err.name === "ChromaConnectionError" ? "" : ` (${err.message})`;
            throw new Error(`Chroma ne répond pas sur ${target.url}. Lance le serveur : npx chroma run --path ./codetovecto-chroma${detail}`);
        }
    },

    async save(records, { root, target, force }) {
        const chroma = connect(root, target);
        const existing = await findCollection(chroma, target.collection);
        if (existing && !isOurs(existing) && !force) throw refuse(target.collection);

        // On remplit une collection temporaire, puis on la renomme : si le scan échoue, l'ancien index reste intact
        const tmpName = `${target.collection}-tmp`;
        const leftover = await findCollection(chroma, tmpName);
        if (leftover) {
            if (!isOurs(leftover) && !force) throw refuse(tmpName);
            await chroma.deleteCollection({ name: tmpName });
        }
        const fresh = await chroma.createCollection({
            name: tmpName,
            metadata: { ...MARKER },
            configuration: { hnsw: { space: "cosine" } },
            embeddingFunction: null,
        });

        const size = Math.min(BATCH, await chroma.getMaxBatchSize().catch(() => BATCH));
        for (let i = 0; i < records.length; i += size) {
            const batch = records.slice(i, i + size);
            await fresh.add({
                ids: batch.map((r) => r.id),
                embeddings: batch.map((r) => r.vector),
                documents: batch.map((r) => r.code),
                // Chroma n'accepte que des string, number ou boolean dans les métadonnées
                metadatas: batch.map((r) => ({
                    name: String(r.name),
                    type: String(r.type),
                    file: String(r.file),
                    path: String(r.path),
                    scope: r.scope || "",
                    startLine: r.startLine || 0,
                    endLine: r.endLine || 0,
                })),
            });
        }

        if (existing) await chroma.deleteCollection({ name: target.collection });
        await fresh.modify({ name: target.collection });
        return { count: records.length };
    },

    async search(vector, { root, target, limit = 5 }) {
        const chroma = connect(root, target);
        const collection = await findCollection(chroma, target.collection);
        if (!collection) throw new IndexNotFoundError(`${target.url} · collection ${target.collection}`);
        const result = await collection.query({
            queryEmbeddings: [vector],
            nResults: limit,
            include: ["documents", "metadatas", "distances"],
        });
        const ids = result.ids[0] || [];
        return ids.map((id, i) => toHit(
            { id, ...result.metadatas[0][i], code: result.documents[0][i] },
            1 - result.distances[0][i],
        ));
    },

    defaultCollection,
};
