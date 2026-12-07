// src/parsers/html.parser.js
// Repère les blocs de structure (body, section, div avec id ou classe, script…) et renvoie leur arbre avec leurs lignes.
const { parse: parseHtml } = require("node-html-parser");
const { lineLocator } = require("../utils/lines");

const STRUCTURAL = new Set(["body", "main", "header", "footer", "section", "article", "aside", "nav", "form", "script", "style"]);

function isUnit(element, tag) {
    if (STRUCTURAL.has(tag)) return true;
    // Un div n'est retenu que s'il a un id ou une classe : les autres ne sont que de la mise en page
    if (tag === "div") {
        const attrs = element.attributes || {};
        return !!(attrs.id || attrs.class);
    }
    return false;
}

// section#hero.dark.large
function elementName(element, tag) {
    const attrs = element.attributes || {};
    const id = attrs.id ? `#${attrs.id.trim()}` : "";
    const classes = attrs.class ? attrs.class.trim().split(/\s+/).filter(Boolean).map((c) => `.${c}`).join("") : "";
    return (tag + id + classes).slice(0, 80);
}

function unitsIn(element, lineOf) {
    const units = [];
    for (const child of element.childNodes || []) {
        if (!child.tagName) continue;
        const tag = child.tagName.toLowerCase();
        if (!isUnit(child, tag)) {
            units.push(...unitsIn(child, lineOf));
            continue;
        }
        const [start, end] = child.range || [0, 0];
        units.push({
            type: `html-${tag}`,
            name: elementName(child, tag),
            sep: " > ",
            startLine: lineOf(start),
            endLine: lineOf(Math.max(start, end - 1)),
            children: unitsIn(child, lineOf),
        });
    }
    return units.sort((a, b) => a.startLine - b.startLine);
}

module.exports = {
    rootType: "html-document",
    // « -- » est interdit dans un commentaire HTML
    placeholder: (unit) => `<!-- … ${unit.name.replace(/--/g, "- -")} -->`,
    parse(content) {
        return unitsIn(parseHtml(content), lineLocator(content));
    },
};
