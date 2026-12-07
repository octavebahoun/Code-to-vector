// src/core/chunker.js
// Découpe un fichier en chunks prêts à vectoriser, selon la règle « émettre ou descendre » :
// une unité qui tient dans le budget est émise entière, ses sous-unités ne sont pas répétées ;
// une unité trop grosse émet ses sous-unités, puis son reste avec des repères à leur place.
const path = require("path");
const jsParser = require("../parsers/js.parser");
const htmlParser = require("../parsers/html.parser");
const { maskSecrets } = require("../utils/secrets");
const { splitLines } = require("../utils/lines");
const { consoleLogger } = require("../utils/logger");
const { splitWindows, toPart } = require("./splitter");
const defaults = require("../config/defaults");

// À incrémenter quand le découpage change : le cache est alors invalidé
const CHUNKER_VERSION = 2;

const PARSERS = {
    ".js": jsParser,
    ".jsx": jsParser,
    ".mjs": jsParser,
    ".cjs": jsParser,
    ".ts": jsParser,
    ".tsx": jsParser,
    ".mts": jsParser,
    ".cts": jsParser,
    ".html": htmlParser,
};

// Sans tokenizer (usage direct, tests) : estimation prudente, 1 token pour 3 caractères
const approxTokens = (text) => Math.ceil(text.length / 3) + 2;

// Réservé dans le budget quand un bloc est coupé : « (k/n) » est ajouté au nom de chaque morceau
const PART_RESERVE = " (9999/9999)";

const header = (rel, type, name) => `// ${rel} · ${type} ${name}`;

/** Assez de vrai code ? Les lignes vides et les repères ne comptent pas. */
function meetsMinimums(lines, config) {
    const content = lines.filter((l) => !l.placeholder && l.text.trim() !== "");
    const chars = content.reduce((total, l) => total + l.text.trim().length, 0);
    return content.length >= (config.minLines ?? 5) && chars >= (config.minCharacters ?? 120);
}

function sliceLines(ctx, startLine, endLine) {
    const out = [];
    for (let line = startLine; line <= endLine; line++) out.push({ text: ctx.lines[line - 1] ?? "", line });
    return out;
}

/** Sous-unités assez grosses, dans l'ordre, sans ligne partagée entre deux d'entre elles. */
function separableChildren(unit, ctx) {
    const kept = [];
    let lastEnd = unit.startLine - 1;
    for (const child of unit.children || []) {
        if (child.startLine <= lastEnd || child.endLine > unit.endLine) continue;
        if (!unit.root && child.startLine === unit.startLine && child.endLine === unit.endLine) continue;
        if (!meetsMinimums(sliceLines(ctx, child.startLine, child.endLine), ctx.config)) continue;
        kept.push(child);
        lastEnd = child.endLine;
    }
    return kept;
}

/** Le texte de l'unité sans ses sous-unités, chacune remplacée par un repère d'une ligne. */
function residual(unit, children, ctx) {
    const out = [];
    let cursor = unit.startLine;
    for (const child of children) {
        out.push(...sliceLines(ctx, cursor, child.startLine - 1));
        const indent = (ctx.lines[child.startLine - 1] || "").match(/^\s*/)[0];
        out.push({ text: indent + ctx.placeholder(child), line: child.startLine, lastLine: child.endLine, placeholder: true });
        cursor = child.endLine + 1;
    }
    out.push(...sliceLines(ctx, cursor, unit.endLine));
    return out;
}

function fits(ctx, type, name, lines) {
    const text = header(ctx.rel, type, name) + "\n" + lines.map((l) => l.text).join("\n");
    return ctx.countTokens(text) <= ctx.maxTokens;
}

// Nom complet (Classe.méthode, fonction > callback), borné : il est répété dans l'en-tête de chaque morceau
const MAX_NAME = 100;
function qualify(unit, parent) {
    const name = parent && !parent.root ? `${parent.qualifiedName}${parent.sep}${unit.name}` : unit.name;
    return name.length > MAX_NAME ? "…" + name.slice(-(MAX_NAME - 1)) : name;
}

function processUnit(unit, parent, ctx) {
    const name = qualify(unit, parent);
    unit.qualifiedName = name;

    if (!unit.root) {
        const whole = sliceLines(ctx, unit.startLine, unit.endLine);
        if (fits(ctx, unit.type, name, whole)) {
            ctx.out.push({ type: unit.type, name, parts: [toPart(whole)] });
            return;
        }
    }

    const children = separableChildren(unit, ctx);
    for (const child of children) processUnit(child, unit, ctx);

    const rest = residual(unit, children, ctx);
    if (!meetsMinimums(rest, ctx.config)) return;
    const single = toPart(rest);
    const parts = fits(ctx, unit.type, name, single.lines)
        ? [single]
        : splitWindows(rest, {
            countTokens: ctx.countTokens,
            maxTokens: ctx.maxTokens,
            header: header(ctx.rel, unit.type, name + PART_RESERVE),
            overlap: ctx.overlap,
        });
    if (parts.length > 0) ctx.out.push({ type: unit.type, name, parts });
}

/**
 * Découpe un fichier en chunks prêts à vectoriser.
 * Ordre : analyse (sur le texte d'origine) → masquage des secrets (mêmes lignes) → émettre ou descendre → ids.
 * embedText (vectorisé) = en-tête « chemin · type nom » + code ; seul `code` est stocké.
 * @param {{ rel: string, content: string }} file rel = chemin POSIX relatif à la racine du projet
 * @param {object} [options]
 * @param {object} [options.config] config (minLines, minCharacters, overlapLines, maxTokensPerChunk)
 * @param {(text: string) => number} [options.countTokens] tokenizer du modèle (tokens spéciaux compris)
 * @param {number} [options.maxTokens] budget d'un chunk, en-tête compris
 */
function chunkFile(file, options = {}) {
    const config = options.config || defaults;
    const extension = path.extname(file.rel);
    const parser = PARSERS[extension];
    if (!parser) return [];

    let units = [];
    try {
        units = parser.parse(file.content, { extension });
    } catch (err) {
        // Fichier illisible : il est quand même indexé, découpé par lignes
        (options.logger || consoleLogger).warn(`Analyse impossible, découpage par lignes : ${file.rel} — ${err.message}`);
    }

    const fileName = path.posix.basename(file.rel);
    const lines = splitLines(maskSecrets(file.content).maskedCode);
    const ctx = {
        rel: file.rel,
        lines,
        config,
        countTokens: options.countTokens || approxTokens,
        maxTokens: options.maxTokens || config.maxTokensPerChunk || 256,
        overlap: config.overlapLines ?? 2,
        placeholder: parser.placeholder,
        out: [],
    };
    // La racine (le fichier) est toujours parcourue : son reste devient le chunk « module »
    const root = { root: true, type: parser.rootType, name: fileName.replace(/\.[^.]+$/, ""), startLine: 1, endLine: lines.length, children: units };
    processUnit(root, null, ctx);

    const entries = ctx.out.sort((a, b) => a.parts[0].startLine - b.parts[0].startLine);
    return entries.flatMap((entry, n) => entry.parts.map((part, k) => {
        const split = entry.parts.length > 1;
        const name = split ? `${entry.name} (${k + 1}/${entry.parts.length})` : entry.name;
        const code = part.lines.map((l) => l.text).join("\n");
        return {
            id: split ? `${file.rel}#${n}.${k + 1}` : `${file.rel}#${n}`,
            name,
            type: entry.type,
            file: fileName,
            path: file.rel,
            startLine: part.startLine,
            endLine: part.endLine,
            code,
            embedText: `${header(file.rel, entry.type, name)}\n${code}`,
        };
    }));
}

module.exports = {
    chunkFile,
    CHUNKER_VERSION,
    // Source unique des extensions gérées : le scanner ne cherche que celles-ci
    SUPPORTED_EXTENSIONS: Object.keys(PARSERS),
};
