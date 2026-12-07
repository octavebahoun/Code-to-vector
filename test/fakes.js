// test/fakes.js — faux embedder déterministe pour tester le pipeline sans télécharger de modèle
const crypto = require("crypto");

const DIMS = 8;

// Vecteur normalisé dérivé du texte : même texte → même vecteur
function fakeVector(text) {
    const bytes = crypto.createHash("sha256").update(text).digest();
    const raw = Array.from({ length: DIMS }, (_, i) => bytes[i] - 128);
    const norm = Math.hypot(...raw) || 1;
    return raw.map((v) => Math.round((v / norm) * 1e6) / 1e6);
}

/**
 * Les textes contenant "FAIL_EMBED" échouent, pour simuler une erreur du modèle.
 * calls garde la liste des textes vectorisés à chaque appel.
 */
function fakeEmbedder({ name = "fake-model", maxTokens = 256 } = {}) {
    const calls = [];
    return {
        calls,
        model: { name, dtype: "fp32", pooling: "mean", normalize: true, queryPrefix: "", documentPrefix: "", dims: DIMS },
        maxTokens,
        countTokens: (text) => Math.ceil(text.length / 4) + 2,
        async embedDocuments(texts) {
            calls.push(texts);
            const vectors = texts.map((t) => (t.includes("FAIL_EMBED") ? null : fakeVector(t)));
            const failed = vectors.flatMap((v, index) => (v ? [] : [{ index, error: "échec simulé" }]));
            return { vectors, failed };
        },
        async embedQuery(text) {
            return fakeVector(text);
        },
    };
}

/** Destination d'export en mémoire : garde le dernier lot de records. */
function memorySink() {
    const sink = {
        name: null,
        last: null,
        async save(records) {
            sink.last = records;
        },
    };
    return sink;
}

module.exports = { fakeEmbedder, fakeVector, memorySink, DIMS };
