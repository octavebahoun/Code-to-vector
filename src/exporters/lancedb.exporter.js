// src/exporters/lancedb.exporter.js
const lancedb = require("@lancedb/lancedb");

module.exports = async function exportLanceDB(records, dbPath) {
    const db = await lancedb.connect(dbPath);

    // Index vide : on supprime la table au lieu d'en créer une sans schéma
    if (records.length === 0) {
        const tables = await db.tableNames();
        if (tables.includes("chunks")) await db.dropTable("chunks");
        return null;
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

    return db.createTable("chunks", rows, { mode: "overwrite" });
};
