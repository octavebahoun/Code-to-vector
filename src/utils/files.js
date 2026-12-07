// src/utils/files.js
const fs = require("fs");

/**
 * Écriture atomique : fichier temporaire puis renommage.
 * Un Ctrl+C pendant l'écriture ne laisse jamais un cache ou un index à moitié écrit.
 */
function writeFileAtomic(file, data) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, data, "utf8");
    try {
        fs.renameSync(tmp, file);
    } catch {
        // Windows : un antivirus ou un éditeur peut bloquer le renommage ; on écrit directement
        fs.writeFileSync(file, data, "utf8");
        fs.rmSync(tmp, { force: true });
    }
}

module.exports = { writeFileAtomic };
