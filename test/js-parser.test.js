// test/js-parser.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const jsParser = require("../src/parsers/js.parser");

function parse(name, content) {
    return jsParser.parse(content, { extension: name.slice(name.lastIndexOf(".")) });
}

// [type nom L début-fin] de chaque unité, sous-unités en dessous
const flat = (units) => units.flatMap((u) => [u, ...flat(u.children)]);
const find = (units, name) => flat(units).find((u) => u.name === name);

test(".ts : les assertions <T>valeur ne cassent plus le parsing", () => {
    const content = [
        "export function lireNombre(valeur: unknown): number {",
        "    const nombre = <number>valeur;",
        "    return nombre;",
        "}",
    ].join("\n");
    assert.ok(find(parse("util.ts", content), "lireNombre"));
});

test(".tsx : JSX et types ensemble", () => {
    const content = [
        "type Props = { titre: string };",
        "export function Carte({ titre }: Props) {",
        "    return <h2>{titre}</h2>;",
        "}",
    ].join("\n");
    const units = parse("Carte.tsx", content);
    assert.equal(find(units, "Carte").type, "function");
    assert.equal(find(units, "Props").type, "type");
});

test(".js : JSX accepté, et Flow en secours", () => {
    assert.ok(find(parse("Bouton.js", "export default function Bouton({ label }) {\n    return <button>{label}</button>;\n}"), "Bouton"));
    const flow = "// @flow\nfunction additionner(a: number, b: number): number {\n    return a + b;\n}";
    assert.ok(find(parse("calcul.js", flow), "additionner"));
});

test("classe : méthodes (privées, statiques, accesseurs, propriétés fléchées) en sous-unités", () => {
    const units = parse("service.ts", [
        "export class Service extends Base {",
        "    #cache = new Map();",
        "    surClic = () => { this.ouvrir(); };",
        "    static creer() { return new Service(); }",
        "    get taille() { return this.#cache.size; }",
        "    #vider() { this.#cache.clear(); }",
        "}",
    ].join("\n"));
    const service = find(units, "Service");
    assert.equal(service.type, "class");
    assert.deepEqual(service.children.map((u) => `${u.type} ${u.name}`), [
        "method surClic", "method creer", "method taille", "method #vider",
    ]);
});

test("noms : routes, tests, affectations, IIFE, objets, wrappers", () => {
    const units = parse("app.js", [
        'app.get("/users", async (req, res) => { res.json([]); });',
        'test("le cache est vidé", () => {});',
        "exports.handler = async (event) => event;",
        "module.exports = function analyser(fichier) {};",
        "Service.prototype.lancer = function () {};",
        "(function () { var interne = function () {}; })();",
        "const gerer = asyncHandler(async (req, res) => {});",
        "module.exports.outils = { lire() {}, ecrire: () => 1, version: 3 };",
        "const [etat, majEtat] = useState(0);",
    ].join("\n"));
    const summary = units.map((u) => `${u.type} ${u.name}`);
    assert.deepEqual(summary, [
        "call app.get /users",
        "call test le cache est vidé",
        "function exports.handler",
        "function analyser",
        "function Service.prototype.lancer",
        "function iife",
        "call gerer",
        "object module.exports.outils",
    ]);
    assert.deepEqual(find(units, "iife").children.map((u) => u.name), ["interne"]);
    assert.deepEqual(find(units, "module.exports.outils").children.map((u) => u.name), ["lire", "ecrire"]);
});

test("TypeScript : interface, enum, namespace", () => {
    const units = parse("types.ts", [
        "export interface Options { racine: string }",
        "enum Couleur { Rouge, Vert }",
        "namespace Outils { export function aide() {} }",
    ].join("\n"));
    assert.deepEqual(units.map((u) => `${u.type} ${u.name}`), ["interface Options", "enum Couleur", "namespace Outils"]);
    assert.deepEqual(units[2].children.map((u) => u.name), ["aide"]);
});

test("lignes : le JSDoc au-dessus fait partie de l'unité, pas le commentaire en fin de ligne précédente", () => {
    const units = parse("total.js", [
        "const taux = 0.2; // TVA",
        "/**",
        " * Calcule le total TTC.",
        " */",
        "function total(prix) {",
        "    return prix * (1 + taux);",
        "}",
    ].join("\n"));
    assert.deepEqual([units[0].name, units[0].startLine, units[0].endLine], ["total", 2, 7]);
});

test("fichier illisible : erreur levée (le chunker se rabat sur un découpage par lignes)", () => {
    assert.throws(() => parse("conflit.js", "<<<<<<< HEAD\nconst a = 1;\n=======\nconst a = 2;\n>>>>>>> autre\n"));
});
