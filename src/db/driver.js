// src/db/driver.js
// Les drivers (LanceDB, Chroma…) ne sont pas des dépendances de codetovecto :
// on les cherche d'abord dans le projet de l'utilisateur, puis à côté de codetovecto.
const { MissingDriverError } = require("./errors");

function loadDriver(pkg, { root = process.cwd(), db } = {}) {
    let resolved;
    try {
        resolved = require.resolve(pkg, { paths: [root, __dirname] });
    } catch (err) {
        if (err.code === "MODULE_NOT_FOUND") throw new MissingDriverError(pkg, db);
        throw err;
    }
    try {
        return require(resolved);
    } catch (err) {
        throw new Error(`Impossible de charger ${pkg} (${err.message}). Réinstalle-le : npm i ${pkg}`);
    }
}

module.exports = { loadDriver };
