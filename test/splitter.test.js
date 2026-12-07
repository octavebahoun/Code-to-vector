// test/splitter.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { splitWindows } = require("../src/core/splitter");

const countTokens = (text) => Math.ceil(text.length / 4) + 2;
const HEADER = "// src/a.js · function f (9999/9999)";
const lines = (texts) => texts.map((text, i) => ({ text, line: i + 1 }));
const numbered = (n) => lines(Array.from({ length: n }, (_, i) => `    const valeur${i} = calculer(${i}, "texte numéro ${i}");`));
const tokens = (part) => countTokens(HEADER + "\n" + part.lines.map((l) => l.text).join("\n"));

test("tout tient : un seul morceau", () => {
    const parts = splitWindows(numbered(3), { countTokens, maxTokens: 256, header: HEADER });
    assert.equal(parts.length, 1);
    assert.deepEqual([parts[0].startLine, parts[0].endLine], [1, 3]);
});

test("trop long : morceaux dans le budget, 2 lignes de chevauchement, rien de perdu", () => {
    const input = numbered(60);
    const parts = splitWindows(input, { countTokens, maxTokens: 120, header: HEADER, overlap: 2 });
    assert.ok(parts.length > 3);
    for (const part of parts) assert.ok(tokens(part) <= 120, `${tokens(part)} tokens`);
    for (let k = 1; k < parts.length; k++) {
        assert.equal(parts[k].startLine, parts[k - 1].endLine - 1, "chevauchement de 2 lignes");
    }
    assert.equal(parts[0].startLine, 1);
    assert.equal(parts.at(-1).endLine, 60);
});

test("sans chevauchement : chaque ligne apparaît une seule fois", () => {
    const parts = splitWindows(numbered(40), { countTokens, maxTokens: 120, header: HEADER, overlap: 0 });
    const seen = parts.flatMap((p) => p.lines.map((l) => l.line));
    assert.deepEqual(seen, Array.from({ length: 40 }, (_, i) => i + 1));
});

test("ligne géante (code minifié) : coupée en morceaux qui tiennent, sans rien perdre", () => {
    const giant = Array.from({ length: 400 }, (_, i) => `a${i}=f(${i});`).join("");
    const parts = splitWindows(lines([giant]), { countTokens, maxTokens: 100, header: HEADER });
    assert.ok(parts.length > 5);
    for (const part of parts) assert.ok(tokens(part) <= 100);
    assert.equal(parts.map((p) => p.lines.map((l) => l.text).join("")).join(""), giant);
    assert.ok(parts.every((p) => p.startLine === 1 && p.endLine === 1));
});

test("lignes vides en bord de morceau retirées", () => {
    const parts = splitWindows(lines(["", "  ", "const a = 1;", "", "const b = 2;", ""]), { countTokens, maxTokens: 256, header: HEADER });
    assert.deepEqual(parts[0].lines.map((l) => l.text), ["const a = 1;", "", "const b = 2;"]);
    assert.deepEqual([parts[0].startLine, parts[0].endLine], [3, 5]);
});
