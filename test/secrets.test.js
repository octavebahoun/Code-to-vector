// test/secrets.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { maskSecrets, MASK } = require("../src/utils/secrets");

// Lignes de corps base64 d'une clé PEM (hors lignes BEGIN/END et en-têtes "Proc-Type: …")
function bodyLines(pem) {
    return pem.split("\n").filter((line) => /^[A-Za-z0-9+/=]{16,}$/.test(line));
}

function generateKeys() {
    const keys = [];
    for (let i = 0; i < 5; i++) {
        const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
        keys.push(["RSA PKCS#1", rsa.export({ type: "pkcs1", format: "pem" })]);
        keys.push(["RSA PKCS#8", rsa.export({ type: "pkcs8", format: "pem" })]);
    }
    const ec = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    keys.push(["EC SEC1", ec.export({ type: "sec1", format: "pem" })]);
    keys.push(["EC PKCS#8", ec.export({ type: "pkcs8", format: "pem" })]);
    const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    keys.push(["PKCS#8 chiffrée", rsa.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "test" })]);
    keys.push(["PKCS#1 chiffrée (Proc-Type)", rsa.export({ type: "pkcs1", format: "pem", cipher: "aes-256-cbc", passphrase: "test" })]);
    return keys;
}

test("aucune ligne du corps d'une clé privée ne survit (texte brut, chaîne JS, template literal)", () => {
    for (const [label, pem] of generateKeys()) {
        const variants = {
            brut: pem,
            "chaîne JS": `const key = ${JSON.stringify(pem)};`,
            "template literal": "const key = `" + pem + "`;",
        };
        for (const [variant, source] of Object.entries(variants)) {
            const { maskedCode, detected } = maskSecrets(source);
            assert.equal(detected, true, `${label} / ${variant} : non détectée`);
            for (const line of bodyLines(pem)) {
                assert.ok(!maskedCode.includes(line), `${label} / ${variant} : une ligne du corps a fuité`);
            }
        }
    }
});

test("le masquage d'une clé garde le même nombre de lignes", () => {
    const pem = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
    const source = "function f() {\n  const k = `" + pem + "`;\n  return k;\n}";
    const { maskedCode } = maskSecrets(source);
    assert.equal(maskedCode.split("\n").length, source.split("\n").length);
});

test("une clé tronquée (sans ligne END) est masquée aussi", () => {
    const pem = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
    const truncated = pem.split("\n").slice(0, 10).join("\n");
    const { maskedCode } = maskSecrets("const k = `" + truncated + "`;");
    for (const line of bodyLines(truncated)) assert.ok(!maskedCode.includes(line));
});

test("les jetons connus sont masqués", () => {
    const tokens = [
        "AKIA" + "ABCDEFGHIJKLMNOP",
        "sk_live_" + "a".repeat(24),
        "sk-or-v1-" + "0123456789abcdef".repeat(4),
        "sk-proj-" + "Ab1_".repeat(10),
        "sk-ant-api03-" + "x".repeat(40),
        "sk-" + "A1b2C3d4".repeat(6),
        "ghp_" + "a1B2c3D4e5".repeat(4),
        "github_pat_" + "a".repeat(30),
        "xoxb-" + "123456789012-abcdef",
        "AIza" + "B".repeat(35),
    ];
    for (const token of tokens) {
        const { maskedCode, detected } = maskSecrets(`call("${token}");`);
        assert.equal(detected, true, token);
        assert.ok(!maskedCode.includes(token), token);
    }
});

test("affectation de secret : on garde le nom et les guillemets", () => {
    assert.equal(
        maskSecrets('const apiKey = "abcdEFGH1234ijklMNOP";').maskedCode,
        `const apiKey = "${MASK}";`
    );
    assert.equal(
        maskSecrets("password: 'hunter2hunter2hunter2',").maskedCode,
        `password: '${MASK}',`
    );
    assert.equal(
        maskSecrets('{ "api_key": "ZXhhbXBsZS1rZXktdmFsdWU=" }').maskedCode,
        `{ "api_key": "${MASK}" }`
    );
});

test("le code sans secret n'est pas modifié", () => {
    const code = [
        'const authorName = "OctavePrecieuxMahunan";',
        'const keyboardLayout = "AZERTYAZERTYAZERTY";',
        'const header = "-----BEGIN PUBLIC KEY-----";',
        "const token = getToken();",
    ].join("\n");
    const { maskedCode, detected } = maskSecrets(code);
    assert.equal(maskedCode, code);
    assert.equal(detected, false);
});

test("masquer deux fois donne le même résultat", () => {
    const pem = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" });
    const once = maskSecrets(`const a = ${JSON.stringify(pem)}; const secret = "abcdefghijklmnopqrstuv";`).maskedCode;
    assert.equal(maskSecrets(once).maskedCode, once);
});
