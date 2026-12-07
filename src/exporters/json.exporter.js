// src/exporters/json.exporter.js
const { writeFileAtomic } = require("../utils/files");

// Un chunk par ligne : le fichier reste lisible et diffable
module.exports = async function exportJson(records, filePath) {
    const rows = records.map((r) => JSON.stringify({
        id: r.id,
        name: r.name,
        type: r.type,
        file: r.file,
        path: r.path,
        scope: r.scope,
        startLine: r.startLine,
        endLine: r.endLine,
        code: r.code,
        embedding: r.vector,
    }));
    writeFileAtomic(filePath, rows.length ? "[\n" + rows.join(",\n") + "\n]\n" : "[]\n");
    return filePath;
};
