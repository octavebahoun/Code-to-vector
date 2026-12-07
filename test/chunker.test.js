// test/chunker.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { chunkFile } = require("../src/core/chunker");
const { maskSecrets } = require("../src/utils/secrets");
const { splitLines } = require("../src/utils/lines");
const defaults = require("../src/config/defaults");
const { memoryLogger } = require("./helpers");

// Même compteur que le faux embedder : déterministe, sans modèle
const countTokens = (text) => Math.ceil(text.length / 4) + 2;

function chunk(rel, content, { maxTokens = 256, logger = memoryLogger() } = {}) {
    return chunkFile({ rel, content }, { config: defaults, countTokens, maxTokens, logger });
}

function method(name, steps = 3) {
    return [
        `    ${name}(entree) {`,
        ...Array.from({ length: steps }, (_, i) => `        const etape${i} = this.transformer(entree, "${name} étape ${i}");`),
        "        return entree;",
        "    }",
    ];
}

function serviceClass(methods) {
    return [
        "export class Service {",
        '    static VERSION = "3.0.0";',
        "    tentatives = 3;",
        "    delaiMaximum = 1000;",
        '    adresse = "http://localhost:11434/v1/embeddings";',
        "    get pret() { return this.tentatives > 0; }",
        ...methods.flatMap((m) => method(m)),
        "}",
    ].join("\n");
}

// ---------- Propriété : aucune ligne dans 2 chunks (hors chevauchement des morceaux d'un même bloc) ----------

const PLACEHOLDER = /^\s*(\/\* … .* \*\/|<!-- … .* -->)$/;
const unitOf = (id) => id.replace(/\.\d+$/, "");

function assertNoDuplicatedLine(chunks, content, overlap = defaults.overlapLines) {
    const inSource = new Map();
    for (const line of splitLines(maskSecrets(content).maskedCode)) {
        if (line.trim()) inSource.set(line, (inSource.get(line) || 0) + 1);
    }
    const used = new Map();
    let previous = null;
    for (const c of chunks) {
        let lines = c.code.split("\n");
        if (previous && unitOf(previous.id) === unitOf(c.id)) {
            const before = previous.code.split("\n");
            let m = Math.min(overlap, before.length, lines.length);
            while (m > 0 && before.slice(-m).join("\n") !== lines.slice(0, m).join("\n")) m--;
            lines = lines.slice(m);
        }
        for (const line of lines) {
            if (!line.trim() || PLACEHOLDER.test(line) || !inSource.has(line)) continue;
            used.set(line, (used.get(line) || 0) + 1);
            assert.ok(used.get(line) <= inSource.get(line), `${c.id} : ligne répétée « ${line.trim()} »`);
        }
        previous = c;
    }
}

function assertWithinBudget(chunks, maxTokens) {
    for (const c of chunks) {
        assert.ok(countTokens(c.embedText) <= maxTokens, `${c.id} : ${countTokens(c.embedText)} tokens > ${maxTokens}`);
    }
}

// ---------- Émettre ou descendre ----------

test("classe qui tient dans le budget : 1 seul chunk, ses méthodes ne sont pas répétées", () => {
    const chunks = chunk("src/service.js", serviceClass(["lire", "ecrire", "effacer"]), { maxTokens: 1024 });
    assert.deepEqual(chunks.map((c) => `${c.type} ${c.name}`), ["class Service"]);
});

test("classe trop grosse : 1 chunk par méthode (Classe.méthode), puis le reste avec des repères", () => {
    const content = serviceClass(["lire", "ecrire", "effacer"]);
    const chunks = chunk("src/service.js", content, { maxTokens: 120 });
    assert.deepEqual(chunks.map((c) => `${c.type} ${c.name}`), [
        "class Service", "method Service.lire", "method Service.ecrire", "method Service.effacer",
    ]);
    const rest = chunks[0].code;
    assert.match(rest, /\/\* … method lire \*\//);
    assert.match(rest, /get pret\(\)/, "une unité trop petite reste dans le texte du parent");
    assert.doesNotMatch(rest, /étape/);
    assertNoDuplicatedLine(chunks, content);
    assertWithinBudget(chunks, 120);
});

test("fonction trop grosse sans sous-unité : morceaux (k/n), ids #n.k, chevauchement de 2 lignes", () => {
    const body = Array.from({ length: 40 }, (_, i) => `    total += calculerLigne(commande.lignes[${i}], "remise ${i}");`);
    const content = ["function facturer(commande) {", "    let total = 0;", ...body, "    return total;", "}"].join("\n");
    const chunks = chunk("src/facture.js", content, { maxTokens: 160 });
    assert.ok(chunks.length > 2);
    chunks.forEach((c, k) => {
        assert.equal(c.id, `src/facture.js#0.${k + 1}`);
        assert.equal(c.name, `facturer (${k + 1}/${chunks.length})`);
        assert.ok(c.embedText.startsWith(`// src/facture.js · function facturer (${k + 1}/${chunks.length})\n`));
        if (k > 0) assert.equal(c.startLine, chunks[k - 1].endLine - 1);
    });
    assert.deepEqual([chunks[0].startLine, chunks.at(-1).endLine], [1, 44]);
    assertWithinBudget(chunks, 160);
    assertNoDuplicatedLine(chunks, content);
});

test("le code de haut niveau devient un chunk « module », avec des repères à la place des unités", () => {
    const content = [
        'const fs = require("fs");',
        'const path = require("path");',
        'const { lireConfiguration } = require("./config");',
        "",
        "function charger(fichier) {",
        '    const contenu = fs.readFileSync(path.resolve(fichier), "utf8");',
        "    const lignes = contenu.split(String.fromCharCode(10));",
        '    console.log("Fichier chargé avec succès :", fichier, lignes.length);',
        "    return lignes;",
        "}",
        "",
        "const configuration = lireConfiguration(process.cwd());",
        "module.exports = { charger, configuration };",
    ].join("\n");
    const chunks = chunk("src/charger.js", content);
    assert.deepEqual(chunks.map((c) => `${c.type} ${c.name}`), ["module charger", "function charger"]);
    assert.match(chunks[0].code, /\/\* … function charger \*\//);
    assert.match(chunks[0].code, /module\.exports/);
    assertNoDuplicatedLine(chunks, content);
});

test("secrets masqués, et numéros de ligne intacts après une clé PEM de plusieurs lignes", () => {
    const pem = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" });
    const before = "const CLE = `" + pem + "`;\n\n";
    const fn = [
        "function signer(message) {",
        "    const signature = crypto.sign(null, Buffer.from(message), CLE);",
        '    console.log("Message signé avec la clé privée du service :", message);',
        '    return signature.toString("base64");',
        "}",
    ].join("\n");
    const chunks = chunk("src/signer.js", before + fn);
    const signer = chunks.find((c) => c.name === "signer");
    assert.equal(signer.startLine, before.split("\n").length);
    for (const line of pem.split("\n").filter((l) => /^[A-Za-z0-9+/=]{16,}$/.test(l))) {
        assert.ok(!chunks.some((c) => c.embedText.includes(line)), "une ligne de la clé a fuité");
    }
});

test("ids uniques et stables d'un découpage à l'autre", () => {
    const content = fs.readFileSync(path.join(__dirname, "..", "src/core/pipeline.js"), "utf8");
    const first = chunk("src/core/pipeline.js", content, { maxTokens: 128 }).map((c) => c.id);
    const second = chunk("src/core/pipeline.js", content, { maxTokens: 128 }).map((c) => c.id);
    assert.deepEqual(first, second);
    assert.equal(new Set(first).size, first.length);
});

test("fichier illisible : découpé par lignes quand même, avec un avertissement", () => {
    const lines = Array.from({ length: 12 }, (_, i) => `const valeur${i} = calculer(${i}, "une ligne de texte assez longue");`);
    const content = ["<<<<<<< HEAD", ...lines, "=======", ">>>>>>> autre"].join("\n");
    const logger = memoryLogger();
    const chunks = chunk("src/conflit.js", content, { logger });
    assert.deepEqual(chunks.map((c) => c.type), ["module"]);
    assert.ok(logger.messages.warn.some((m) => m.includes("src/conflit.js")));
});

test("HTML : un body trop gros est découpé en sections, avec des repères <!-- … -->", () => {
    const section = (id) => [
        `    <section id="${id}">`,
        `      <h2>Titre de la section ${id}</h2>`,
        `      <p>Premier paragraphe de la section ${id}, avec assez de texte pour compter.</p>`,
        `      <p>Second paragraphe de la section ${id}, lui aussi assez long pour compter.</p>`,
        "    </section>",
    ];
    const content = [
        "<!DOCTYPE html>",
        "<html>",
        "  <body>",
        "    <h1>Accueil du site de démonstration de codetovecto</h1>",
        "    <p>Introduction : ce texte reste dans le body, hors des sections.</p>",
        "    <p>Deuxième ligne d'introduction, elle aussi dans le body.</p>",
        ...section("a"),
        ...section("b"),
        "  </body>",
        "</html>",
    ].join("\n");
    const chunks = chunk("site/index.html", content, { maxTokens: 120 });
    assert.deepEqual(chunks.map((c) => `${c.type} ${c.name}`), [
        "html-body body", "html-section body > section#a", "html-section body > section#b",
    ]);
    assert.match(chunks[0].code, /<!-- … section#a -->/);
    assert.equal(chunks[1].startLine, 7);
    assertNoDuplicatedLine(chunks, content);
    assertWithinBudget(chunks, 120);
});

// Propriété vérifiée sur un vrai code : les sources du package lui-même
test("sources du package : budget respecté et aucune ligne dans 2 chunks", () => {
    const root = path.join(__dirname, "..");
    const files = ["src", "test"].flatMap((dir) => fs.readdirSync(path.join(root, dir), { recursive: true })
        .filter((f) => f.endsWith(".js"))
        .map((f) => path.posix.join(dir, f.split(path.sep).join("/"))));
    assert.ok(files.length > 10);
    for (const maxTokens of [96, 160, 256]) {
        for (const rel of files) {
            const content = fs.readFileSync(path.join(root, rel), "utf8");
            const chunks = chunk(rel, content, { maxTokens });
            assertWithinBudget(chunks, maxTokens);
            assertNoDuplicatedLine(chunks, content);
            assert.equal(new Set(chunks.map((c) => c.id)).size, chunks.length, `${rel} : ids en double`);
        }
    }
});

// Avec le vrai tokenizer du modèle : aucun chunk ne dépasse 256 tokens, donc rien n'est tronqué en silence
test("E2E : budget respecté avec le vrai tokenizer (CODETOVECTO_E2E=1)", { skip: !process.env.CODETOVECTO_E2E }, async () => {
    const { getEmbedder } = require("../src/core/embedder");
    const embedder = await getEmbedder({}, { maxTokens: 256 });
    const root = path.join(__dirname, "..");
    for (const rel of ["src/core/pipeline.js", "src/parsers/js.parser.js", "test/chunker.test.js"]) {
        const content = fs.readFileSync(path.join(root, rel), "utf8");
        const chunks = chunkFile({ rel, content }, { config: defaults, countTokens: embedder.countTokens, maxTokens: embedder.maxTokens });
        for (const c of chunks) {
            const tokens = embedder.countTokens(c.embedText);
            assert.ok(tokens <= 256, `${c.id} : ${tokens} tokens`);
        }
        assertNoDuplicatedLine(chunks, content);
    }
});
