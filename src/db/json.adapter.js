// src/db/json.adapter.js
// Base par défaut, sans dépendance : un fichier JSON, et une recherche par force brute.
// Les vecteurs sont normalisés : le produit scalaire est la similarité cosinus.
const fs = require("fs");
const path = require("path");
const { writeFileAtomic } = require("../utils/files");
const { IndexNotFoundError } = require("./errors");
const { toHit } = require("./index");

const DEFAULT_PATH = "codetovecto-output.json";

// Fichier déjà chargé, gardé tant qu'il n'a pas changé (plusieurs recherches de suite dans une app)
const loaded = new Map();

function load(file) {
    let stat;
    try {
        stat = fs.statSync(file);
    } catch {
        throw new IndexNotFoundError(file);
    }
    const stamp = `${stat.mtimeMs}:${stat.size}`;
    const cached = loaded.get(file);
    if (cached && cached.stamp === stamp) return cached.rows;

    const rows = JSON.parse(fs.readFileSync(file, "utf8")).map((row) => ({ ...row, embedding: Float32Array.from(row.embedding) }));
    loaded.set(file, { stamp, rows });
    return rows;
}

function dot(a, b) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
}

module.exports = {
    name: "json",
    driver: null,

    resolveTarget({ cli = {} } = {}) {
        return { path: cli.output || DEFAULT_PATH };
    },

    describe: (target) => target.path,

    // Un chunk par ligne : le fichier reste lisible et diffable
    async save(records, { root, target }) {
        const file = path.resolve(root, target.path);
        const rows = records.map((r) => JSON.stringify({
            id: r.id,
            name: r.name,
            type: r.type,
            file: r.file,
            path: r.path,
            scope: r.scope || "",
            startLine: r.startLine || 0,
            endLine: r.endLine || 0,
            code: r.code,
            embedding: r.vector,
        }));
        writeFileAtomic(file, rows.length ? "[\n" + rows.join(",\n") + "\n]\n" : "[]\n");
        loaded.delete(file);
        return { count: rows.length };
    },

    async search(vector, { root, target, limit = 5 }) {
        const rows = load(path.resolve(root, target.path));
        if (rows.length === 0) return [];
        if (rows[0].embedding.length !== vector.length) {
            throw new Error(`Dimensions différentes : index en ${rows[0].embedding.length}, question en ${vector.length}. Relance npx codetovecto scan`);
        }
        return rows
            .map((row) => ({ row, score: dot(vector, row.embedding) }))
            .sort((a, b) => b.score - a.score)
            .slice(0, limit)
            .map(({ row, score }) => toHit(row, score));
    },
};
