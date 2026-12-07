// src/utils/lines.js
// Mêmes fins de ligne que Babel : les numéros de ligne de l'AST et ceux du texte coïncident.
const LINE_BREAK = /\r\n?|[\n\u2028\u2029]/g;

function splitLines(text) {
    return text.split(LINE_BREAK);
}

/** Numéro de ligne (à partir de 1) d'une position dans le texte : (offset) → ligne. */
function lineLocator(text) {
    const starts = [0];
    for (const match of text.matchAll(LINE_BREAK)) starts.push(match.index + match[0].length);
    return (offset) => {
        let lo = 0;
        let hi = starts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (starts[mid] <= offset) lo = mid;
            else hi = mid - 1;
        }
        return lo + 1;
    };
}

module.exports = { splitLines, lineLocator, LINE_BREAK };
