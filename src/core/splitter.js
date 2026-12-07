// src/core/splitter.js
// Coupe une suite de lignes en morceaux qui tiennent dans le budget de tokens du modèle.
// line = { text, line, lastLine? } : lastLine sert aux repères qui remplacent tout un bloc.

const SOFT_BREAK = /[\s,;{}()[\]]/;

/**
 * Coupe une ligne trop longue (code minifié) en morceaux qui tiennent chacun dans `available` tokens.
 * Coupe de préférence après une espace ou une ponctuation, pour ne pas trancher un identifiant.
 */
function hardSplit(line, cost, available) {
    if (cost(line.text) <= available) return [line];
    const pieces = [];
    let rest = line.text;
    while (rest.length > 0) {
        if (cost(rest) <= available) {
            pieces.push(rest);
            break;
        }
        let lo = 1;
        let hi = rest.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (cost(rest.slice(0, mid)) <= available) lo = mid;
            else hi = mid - 1;
        }
        let cut = lo;
        for (let i = lo - 1; i > lo * 0.75; i--) {
            if (SOFT_BREAK.test(rest[i])) {
                cut = i + 1;
                break;
            }
        }
        pieces.push(rest.slice(0, cut));
        rest = rest.slice(cut);
    }
    return pieces.map((text) => ({ ...line, text }));
}

const isBlank = (line) => !line.placeholder && line.text.trim() === "";

/** Morceau final : sans lignes vides au début ni à la fin. */
function toPart(lines) {
    let start = 0;
    let end = lines.length;
    while (start < end && isBlank(lines[start])) start++;
    while (end > start && isBlank(lines[end - 1])) end--;
    if (start === end) return null;
    const kept = lines.slice(start, end);
    const last = kept[kept.length - 1];
    return { lines: kept, startLine: kept[0].line, endLine: last.lastLine || last.line };
}

/**
 * Découpe en fenêtres de lignes consécutives, avec `overlap` lignes reprises d'une fenêtre à la suivante.
 * Chaque fenêtre, précédée de `header`, compte au plus `maxTokens` tokens (vérifié avec le vrai tokenizer).
 * @param {Array<{text: string, line: number}>} lines
 * @param {{ countTokens: (text: string) => number, maxTokens: number, header: string, overlap?: number }} options
 * @returns {Array<{ lines: Array, startLine: number, endLine: number }>}
 */
function splitWindows(lines, { countTokens, maxTokens, header, overlap = 2 }) {
    // countTokens inclut les tokens spéciaux du modèle ([CLS], [SEP]) : on les compte une seule fois
    const special = countTokens("");
    const cost = (text) => countTokens(text + "\n") - special;
    const available = Math.max(1, maxTokens - special - cost(header));
    const fits = (window) => countTokens(header + "\n" + window.map((l) => l.text).join("\n")) <= maxTokens;

    const pieces = lines.flatMap((line) => hardSplit(line, cost, available));
    const costs = pieces.map((piece) => cost(piece.text));
    const sum = (from, to) => costs.slice(from, to).reduce((total, c) => total + c, 0);

    const parts = [];
    let i = 0;
    while (i < pieces.length) {
        let j = i;
        let total = 0;
        while (j < pieces.length && total + costs[j] <= available) {
            total += costs[j];
            j++;
        }
        if (j === i) j = i + 1;
        // La somme par ligne est exacte pour les tokenizers WordPiece ; on vérifie quand même
        while (j - i > 1 && !fits(pieces.slice(i, j))) j--;

        const part = toPart(pieces.slice(i, j));
        if (part) parts.push(part);
        if (j >= pieces.length) break;

        // Chevauchement : les dernières lignes sont reprises, si elles laissent de la place à la suite
        let next = Math.max(j - overlap, i + 1);
        while (next < j && sum(next, j) + costs[j] > available) next++;
        i = next;
    }
    return parts;
}

module.exports = { splitWindows, toPart };
