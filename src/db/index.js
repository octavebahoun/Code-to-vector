// src/db/index.js
// Une base = un adapter. Ajouter une base (Qdrant…) : un fichier src/db/<nom>.adapter.js et une ligne ici.
//
// Contrat d'un adapter :
//   name                                   nom affiché
//   driver                                 paquet npm à installer, ou null
//   resolveTarget({ root, config, cli })   → où écrire : { path } ou { url, collection } (gardé dans le manifeste)
//   describe(target)                       → texte court pour les logs
//   async ping(ctx)                        facultatif : échoue vite si le serveur ne répond pas
//   async save(records, ctx)               REMPLACE tout l'index → { count }
//   async search(vector, { limit, ...ctx }) → résultats, du plus proche au plus lointain, avec un score cosinus
// ctx = { root, target, force }
// record = { id, vector, name, type, file, path, scope, startLine, endLine, code }

const ADAPTERS = {
    json: () => require("./json.adapter"),
    lancedb: () => require("./lancedb.adapter"),
    chroma: () => require("./chroma.adapter"),
};

const DB_NAMES = Object.keys(ADAPTERS);
const DEFAULT_DB = "json";

function getAdapter(name = DEFAULT_DB) {
    const load = Object.hasOwn(ADAPTERS, name) ? ADAPTERS[name] : null;
    if (!load) throw new Error(`Base inconnue « ${name} » : choisis ${DB_NAMES.join(", ")}`);
    return load();
}

/** Champs d'un résultat de recherche, communs à toutes les bases. */
function toHit(row, score) {
    return {
        id: row.id,
        name: row.name,
        type: row.type,
        file: row.file,
        path: row.path,
        scope: row.scope || "",
        startLine: Number(row.startLine) || 0,
        endLine: Number(row.endLine) || 0,
        code: row.code,
        score,
    };
}

module.exports = { getAdapter, toHit, DB_NAMES, DEFAULT_DB };
