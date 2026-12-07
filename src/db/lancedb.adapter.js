// src/db/lancedb.adapter.js
// LanceDB : base embarquée (un dossier), sans serveur. Driver à installer : npm i @lancedb/lancedb
const fs = require("fs");
const path = require("path");
const { loadDriver } = require("./driver");
const { IndexNotFoundError } = require("./errors");
const { toHit } = require("./index");

const DRIVER = "@lancedb/lancedb";
const DEFAULT_PATH = "codetovecto-lancedb";
const TABLE = "chunks";

function connect(root, target) {
    const lancedb = loadDriver(DRIVER, { root, db: "lancedb" });
    return lancedb.connect(path.resolve(root, target.path));
}

module.exports = {
    name: "lancedb",
    driver: DRIVER,

    resolveTarget({ cli = {} } = {}) {
        return { path: cli.lancedb || DEFAULT_PATH };
    },

    describe: (target) => target.path,

    async save(records, { root, target }) {
        const db = await connect(root, target);

        // Index vide : la table est supprimée (une table sans ligne n'a pas de schéma)
        if (records.length === 0) {
            if ((await db.tableNames()).includes(TABLE)) await db.dropTable(TABLE);
            return { count: 0 };
        }

        const rows = records.map((r) => ({
            id: r.id,
            name: r.name,
            type: r.type,
            file: r.file,
            path: r.path,
            scope: r.scope || "",
            startLine: r.startLine || 0,
            endLine: r.endLine || 0,
            code: r.code,
            vector: r.vector,
        }));
        const table = await db.createTable(TABLE, rows, { mode: "overwrite" });
        // Chaque écrasement crée une version : on ne garde que la dernière, sinon le dossier grossit à chaque scan
        if (typeof table.optimize === "function") {
            try {
                await table.optimize({ cleanupOlderThan: new Date() });
            } catch {
                // Nettoyage facultatif : l'index est déjà écrit
            }
        }
        return { count: rows.length };
    },

    async search(vector, { root, target, limit = 5 }) {
        const dir = path.resolve(root, target.path);
        if (!fs.existsSync(dir)) throw new IndexNotFoundError(dir);
        const db = await connect(root, target);
        if (!(await db.tableNames()).includes(TABLE)) return []; // index vide
        const table = await db.openTable(TABLE);
        let query = table.vectorSearch(vector);
        if (typeof query.distanceType === "function") query = query.distanceType("cosine");
        const rows = await query.limit(limit).toArray();
        return rows.map((row) => toHit(row, 1 - row._distance));
    },
};
