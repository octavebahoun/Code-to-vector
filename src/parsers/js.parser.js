// src/parsers/js.parser.js
// Repère les unités de code (fonctions, classes, méthodes, objets, appels avec callback, types TS)
// et renvoie leur arbre avec leurs lignes. Le texte, le budget et les noms complets sont gérés par chunker.js.
const parser = require("@babel/parser");
const { splitLines } = require("../utils/lines");

const MEMBER = ".";   // Classe.méthode, objet.propriété
const NESTED = " > "; // fonction > fonction imbriquée

const FUNCTIONS = new Set(["FunctionExpression", "ArrowFunctionExpression", "FunctionDeclaration"]);
const CALLS = new Set(["CallExpression", "OptionalCallExpression", "NewExpression"]);
const WRAPPERS = new Set([
    "TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "TSTypeAssertion",
    "TSInstantiationExpression", "TypeCastExpression", "ParenthesizedExpression", "AwaitExpression",
]);
const SKIPPED_KEYS = new Set([
    "type", "start", "end", "loc", "range", "extra", "errors", "comments", "tokens",
    "leadingComments", "trailingComments", "innerComments",
]);

// Plugins Babel selon l'extension : activer "jsx" sur un .ts casse les assertions <T>valeur.
function pluginSets(extension) {
    switch (extension) {
        case ".ts":
        case ".mts":
        case ".cts":
            return [["typescript", "decorators-legacy"]];
        case ".tsx":
            return [["typescript", "jsx", "decorators-legacy"]];
        default:
            // .js/.jsx/.mjs/.cjs : JSX d'abord, puis Flow en secours
            return [["jsx", "decorators-legacy"], ["jsx", "flow", "decorators-legacy"]];
    }
}

function parseSource(content, extension) {
    let lastError;
    for (const plugins of pluginSets(extension)) {
        try {
            return parser.parse(content, {
                sourceType: "module",
                plugins,
                errorRecovery: true,
                allowReturnOutsideFunction: true,
                allowAwaitOutsideFunction: true,
                allowImportExportEverywhere: true,
                allowUndeclaredExports: true,
            });
        } catch (err) {
            lastError = err;
        }
    }
    throw lastError;
}

// ---------- Noms ----------

function unwrap(node) {
    while (node && WRAPPERS.has(node.type)) node = node.expression || node.argument;
    return node;
}

// Une ligne, au plus `max` caractères (les noms vont dans l'en-tête et dans les repères)
function shorten(text, max) {
    const flat = String(text).replace(/\s+/g, " ").trim();
    return flat.length > max ? flat.slice(0, max - 1) + "…" : flat;
}

function patternName(pattern) {
    if (!pattern) return "";
    switch (pattern.type) {
        case "Identifier": return pattern.name;
        case "AssignmentPattern": return patternName(pattern.left);
        case "RestElement": return patternName(pattern.argument);
        case "ObjectPattern":
            return "{" + pattern.properties.map((p) => patternName(p.value || p.argument)).filter(Boolean).join(", ") + "}";
        case "ArrayPattern":
            return "[" + pattern.elements.map(patternName).filter(Boolean).join(", ") + "]";
        default: return "";
    }
}

function keyName(member, ctx) {
    const key = member.key;
    if (!key) return "anonymous";
    if (member.computed) return `[${shorten(ctx.content.slice(key.start, key.end), 40)}]`;
    switch (key.type) {
        case "Identifier": return key.name;
        case "PrivateName": return `#${key.id.name}`;
        case "StringLiteral":
        case "NumericLiteral": return shorten(key.value, 60);
        default: return shorten(ctx.content.slice(key.start, key.end), 40);
    }
}

/** app.get, module.exports, fetch(…).then : chemin d'un appelant ou d'une cible d'affectation. */
function pathName(node, ctx) {
    const n = unwrap(node);
    if (!n) return "";
    switch (n.type) {
        case "Identifier": return n.name;
        case "ThisExpression": return "this";
        case "Super": return "super";
        case "MemberExpression":
        case "OptionalMemberExpression": {
            const owner = pathName(n.object, ctx);
            if (n.computed) return `${owner}[${shorten(ctx.content.slice(n.property.start, n.property.end), 20)}]`;
            const prop = keyName({ key: n.property }, ctx);
            return owner ? `${owner}.${prop}` : prop;
        }
        default:
            return CALLS.has(n.type) ? `${pathName(n.callee, ctx)}(…)` : "";
    }
}

/** Première chaîne littérale passée à l'appel ou à un appel de la chaîne : app.get("/users") → "/users". */
function firstString(call) {
    for (let current = unwrap(call); current && CALLS.has(current.type);) {
        for (const arg of current.arguments) {
            if (arg.type === "StringLiteral") return arg.value;
            if (arg.type === "TemplateLiteral" && arg.expressions.length === 0) return arg.quasis[0].value.cooked;
        }
        const callee = unwrap(current.callee);
        current = callee && callee.object ? unwrap(callee.object) : null;
    }
    return null;
}

function callName(call, ctx) {
    const label = firstString(call);
    const name = pathName(call.callee, ctx) || "call";
    return shorten(label ? `${name} ${shorten(label, 50)}` : name, 90);
}

// ---------- Unités ----------

const isFunction = (node) => !!node && FUNCTIONS.has(node.type);

/** Un appel « porte du code » s'il reçoit une fonction, ou un objet qui contient des méthodes. */
function carriesCode(call) {
    for (const raw of call.arguments) {
        const arg = unwrap(raw);
        if (!arg) continue;
        if (isFunction(arg)) return true;
        if (CALLS.has(arg.type) && carriesCode(arg)) return true;
        if (arg.type === "ObjectExpression" && arg.properties.some((p) => p.type === "ObjectMethod" || isFunction(unwrap(p.value)))) return true;
    }
    const callee = unwrap(call.callee);
    const owner = callee && callee.object ? unwrap(callee.object) : null;
    return !!owner && CALLS.has(owner.type) && carriesCode(owner);
}

/** Nature d'une valeur qui mérite son propre chunk, ou null. */
function valueKind(value) {
    const v = unwrap(value);
    if (!v) return null;
    if (isFunction(v)) return { type: "function", sep: NESTED };
    if (v.type === "ClassExpression") return { type: "class", sep: MEMBER };
    if (v.type === "ObjectExpression") return { type: "object", sep: MEMBER };
    if (CALLS.has(v.type)) {
        if (isFunction(unwrap(v.callee))) return { type: "function", sep: NESTED }; // IIFE
        if (carriesCode(v)) return { type: "call", sep: NESTED };
    }
    return null;
}

/** Déclarations (seules ou derrière un export). */
function describeDeclaration(node, ctx) {
    const id = node.id && node.id.name;
    switch (node.type) {
        case "FunctionDeclaration": return { type: "function", sep: NESTED, name: id };
        case "ClassDeclaration": return { type: "class", sep: MEMBER, name: id };
        case "TSInterfaceDeclaration": return { type: "interface", sep: MEMBER, name: id };
        case "TSTypeAliasDeclaration": return { type: "type", sep: MEMBER, name: id };
        case "TSEnumDeclaration": return { type: "enum", sep: MEMBER, name: id };
        case "TSModuleDeclaration":
            return { type: "namespace", sep: MEMBER, name: ctx.content.slice(node.id.start, node.id.end) };
        case "VariableDeclaration": {
            const valued = node.declarations.find((d) => valueKind(d.init));
            if (!valued) return null;
            const name = node.declarations.map((d) => patternName(d.id)).filter(Boolean).join(", ");
            return { ...valueKind(valued.init), name };
        }
        default: return null;
    }
}

function describeStatement(node, ctx) {
    let expr = unwrap(node.expression);
    if (expr && expr.type === "UnaryExpression") expr = unwrap(expr.argument); // !function () {}()
    if (!expr) return null;
    if (expr.type === "AssignmentExpression") {
        const kind = valueKind(expr.right);
        const right = unwrap(expr.right);
        return kind && { ...kind, name: (right.id && right.id.name) || pathName(expr.left, ctx) };
    }
    if (CALLS.has(expr.type)) {
        const kind = valueKind(expr);
        if (!kind) return null;
        const callee = unwrap(expr.callee);
        return { ...kind, name: kind.type === "function" ? (callee.id && callee.id.name) || "iife" : callName(expr, ctx) };
    }
    return null;
}

/** → { type, name, sep, scope } si le nœud est une unité ; scope = nœud dont on cherche les sous-unités. */
function describe(node, ctx) {
    switch (node.type) {
        case "ExportNamedDeclaration":
        case "ExportDefaultDeclaration": {
            const decl = node.declaration;
            if (!decl) return null;
            const info = describeDeclaration(decl, ctx)
                || (node.type === "ExportDefaultDeclaration" && valueKind(decl) && { ...valueKind(decl), name: decl.id && decl.id.name });
            return info && { ...info, name: info.name || "default", scope: decl };
        }
        case "ExpressionStatement": {
            const info = describeStatement(node, ctx);
            return info && { ...info, scope: node };
        }
        case "ClassMethod":
        case "ClassPrivateMethod":
        case "ObjectMethod":
            return { type: "method", sep: NESTED, name: keyName(node, ctx), scope: node };
        case "ClassProperty":
        case "ClassPrivateProperty":
        case "ClassAccessorProperty":
        case "ObjectProperty": {
            const kind = valueKind(node.value);
            if (!kind) return null;
            return { ...kind, type: kind.type === "function" ? "method" : kind.type, name: keyName(node, ctx), scope: node };
        }
        default: {
            const info = describeDeclaration(node, ctx);
            return info && { ...info, name: info.name || "anonymous", scope: node };
        }
    }
}

/** Lignes d'une unité, commentaires de tête compris (JSDoc…) s'ils sont seuls sur leur ligne. */
function lineRange(node, ctx) {
    let startLine = node.loc.start.line;
    const comments = node.leadingComments || [];
    for (let i = comments.length - 1; i >= 0; i--) {
        const comment = comments[i];
        if (comment.loc.end.line < startLine - 2) break; // plus d'une ligne vide d'écart
        if (ctx.lines[comment.loc.start.line - 1].slice(0, comment.loc.start.column).trim() !== "") break;
        startLine = comment.loc.start.line;
    }
    return { startLine, endLine: node.loc.end.line };
}

function forEachChild(node, visit) {
    for (const key of Object.keys(node)) {
        if (SKIPPED_KEYS.has(key)) continue;
        const value = node[key];
        if (Array.isArray(value)) {
            for (const child of value) if (child && typeof child.type === "string") visit(child);
        } else if (value && typeof value.type === "string") {
            visit(value);
        }
    }
}

/** Unités les plus proches sous `scope` (sans `scope` lui-même), chacune avec ses propres sous-unités. */
function unitsIn(scope, ctx) {
    const units = [];
    const visit = (node) => {
        const info = describe(node, ctx);
        if (!info) {
            forEachChild(node, visit);
            return;
        }
        units.push({
            type: info.type,
            name: info.name,
            sep: info.sep,
            ...lineRange(node, ctx),
            children: unitsIn(info.scope, ctx),
        });
    };
    forEachChild(scope, visit);
    return units.sort((a, b) => a.startLine - b.startLine);
}

module.exports = {
    rootType: "module",
    // Un nom qui contient « */ » fermerait le commentaire trop tôt
    placeholder: (unit) => `/* … ${unit.type} ${unit.name.replace(/\*\//g, "* /")} */`,
    /** @throws si le fichier est illisible même avec la récupération d'erreurs de Babel */
    parse(content, { extension }) {
        const ast = parseSource(content, extension);
        return unitsIn(ast.program, { content, lines: splitLines(content) });
    },
};
