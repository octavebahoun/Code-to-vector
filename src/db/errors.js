// src/db/errors.js

/** Le paquet de la base choisie n'est pas installé : on dit quoi installer. */
class MissingDriverError extends Error {
    constructor(pkg, db) {
        super(`La base « ${db || pkg} » a besoin du paquet ${pkg}. Installe-le dans ton projet : npm i ${pkg}`);
        this.name = "MissingDriverError";
        this.code = "CODETOVECTO_MISSING_DRIVER";
        this.pkg = pkg;
    }
}

/** Rien à interroger : l'index n'a jamais été construit (ou a été supprimé). */
class IndexNotFoundError extends Error {
    constructor(where) {
        super(`Index introuvable (${where}) : lance d'abord npx codetovecto scan`);
        this.name = "IndexNotFoundError";
        this.code = "CODETOVECTO_NO_INDEX";
    }
}

module.exports = { MissingDriverError, IndexNotFoundError };
