// src/utils/secrets.js
// Masque les secrets avant indexation : le code indexé peut finir dans un fichier partagé ou versionné.

const MASK = "[MASKED_SECRET]";

// À incrémenter dès que les règles changent : le cache est alors invalidé et tout le code re-masqué.
const MASK_VERSION = 2;

// Remplace en gardant les mêmes fins de ligne : le découpage se fait sur le texte masqué,
// avec les numéros de ligne calculés sur le texte d'origine.
function maskKeepingLines(match) {
    return MASK + (match.match(/\r\n?|[\n\u2028\u2029]/g) || []).join("");
}

const RULES = [
    // Clé privée PEM complète : PKCS#8 (BEGIN PRIVATE KEY), PKCS#1 (BEGIN RSA PRIVATE KEY), EC, OPENSSH, PGP…
    // Le bloc entier est remplacé, en-têtes compris (la v2 gardait le début de la clé).
    {
        re: /-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?)-----[\s\S]*?-----END \1-----/g,
        replace: maskKeepingLines,
    },
    // Clé privée tronquée (pas de ligne END) : on masque l'en-tête et tout le corps base64 qui suit
    {
        re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----(?:\\r|\\n|\r|\n|[A-Za-z0-9+\/=])*/g,
        replace: maskKeepingLines,
    },
    // Jetons reconnaissables à leur préfixe
    { re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },                          // AWS
    { re: /\b[rs]k_live_[0-9a-zA-Z]{24,}\b/g },                        // Stripe
    { re: /\bsk-or-v1-[0-9a-zA-Z]{64}\b/g },                           // OpenRouter
    { re: /\bsk-(?:proj|svcacct|admin|ant)-[A-Za-z0-9_-]{20,}/g },     // OpenAI, Anthropic
    { re: /\bsk-[A-Za-z0-9]{48}\b/g },                                 // OpenAI (ancien format)
    { re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g }, // GitHub
    { re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },                         // Slack
    { re: /\bAIza[0-9A-Za-z_-]{35}\b/g },                              // Google
    // Valeur littérale affectée à un nom qui évoque un secret : on garde le nom et les guillemets
    {
        re: /((?:key|secret|token|password|passwd|pwd|auth|credentials?)['"`]?\s*[:=]\s*)(['"`])([A-Za-z0-9_\-.=+\/]{16,})\2/gi,
        replace: (match, prefix, quote) => prefix + quote + MASK + quote,
    },
];

function maskSecrets(code) {
    if (typeof code !== "string" || code.length === 0) {
        return { maskedCode: code, detected: false };
    }

    let detected = false;
    let maskedCode = code;

    for (const rule of RULES) {
        maskedCode = maskedCode.replace(rule.re, (...args) => {
            detected = true;
            return rule.replace ? rule.replace(...args) : MASK;
        });
    }

    return { maskedCode, detected };
}

module.exports = {
    maskSecrets,
    MASK,
    MASK_VERSION,
};
