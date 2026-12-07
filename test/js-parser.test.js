// test/js-parser.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const jsParser = require("../src/parsers/js.parser");
const defaults = require("../src/config/defaults");

function parse(name, content) {
    const extension = name.slice(name.lastIndexOf("."));
    return jsParser({ name, path: name, extension, content }, defaults);
}

test(".ts : les assertions <T>valeur ne cassent plus le parsing", () => {
    const content = [
        "export function lireNombre(valeur: unknown): number {",
        "    const nombre = <number>valeur;",
        "    if (Number.isNaN(nombre)) {",
        "        throw new Error('La valeur fournie n est pas un nombre valide');",
        "    }",
        "    return nombre;",
        "}",
    ].join("\n");
    const chunks = parse("util.ts", content);
    assert.ok(chunks.some((c) => c.name === "lireNombre"));
});

test(".tsx : JSX et types ensemble", () => {
    const content = [
        "type Props = { titre: string };",
        "export function Carte({ titre }: Props) {",
        "    const majuscule = titre.toUpperCase();",
        "    return (",
        "        <section className=\"carte\">",
        "            <h2>{majuscule}</h2>",
        "        </section>",
        "    );",
        "}",
    ].join("\n");
    assert.ok(parse("Carte.tsx", content).some((c) => c.name === "Carte"));
});

test(".js : JSX accepté, et Flow en secours", () => {
    const jsx = [
        "export default function Bouton({ label, onClick }) {",
        "    const classe = label.length > 10 ? 'bouton bouton--long' : 'bouton';",
        "    return (",
        "        <button className={classe} onClick={onClick}>{label}</button>",
        "    );",
        "}",
    ].join("\n");
    assert.ok(parse("Bouton.js", jsx).length > 0);

    const flow = [
        "// @flow",
        "function additionner(a: number, b: number): number {",
        "    const total = a + b;",
        "    console.log('Résultat du calcul de la somme des deux nombres :', total);",
        "    return total;",
        "}",
    ].join("\n");
    assert.ok(parse("calcul.js", flow).some((c) => c.name === "additionner"));
});
