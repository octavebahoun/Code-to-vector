// codetovecto-exemple — pose une question sur ton code à un LLM, avec le contexte trouvé par codetovecto.
//
// Marche avec tout serveur compatible OpenAI (/v1/chat/completions) : Ollama, LM Studio, vLLM, un service en ligne…
// Variables lues dans l'environnement ou dans un fichier .env :
//   LLM_MODEL     le modèle à utiliser, par exemple llama3.2 (sans lui : seuls les chunks trouvés sont affichés)
//   LLM_BASE_URL  défaut : http://localhost:11434/v1 (Ollama) ; LM Studio : http://localhost:1234/v1
//   LLM_API_KEY   facultatif, pour un service en ligne
//
// Lancer : node codetovecto-exemple.js "comment marche l'authentification ?"
const search = require("codetovecto/search");

try {
    process.loadEnvFile(); // .env facultatif
} catch {
    // pas de .env : on garde l'environnement tel quel
}

const BASE_URL = (process.env.LLM_BASE_URL || "http://localhost:11434/v1").replace(/\/+$/, "");
const MODEL = process.env.LLM_MODEL;
const API_KEY = process.env.LLM_API_KEY;
// Au-delà, les petits modèles locaux perdent le fil
const MAX_CONTEXT_CHARS = 12000;

function buildContext(chunks) {
    const parts = [];
    let size = 0;
    for (const c of chunks) {
        const part = `// ${c.path}:${c.startLine}-${c.endLine} (${c.type} ${c.name})\n${c.code}`;
        if (parts.length > 0 && size + part.length > MAX_CONTEXT_CHARS) break;
        parts.push(part);
        size += part.length;
    }
    return parts.join("\n\n");
}

/**
 * @param {string} question
 * @param {object} [options] options de search() : limit, root…
 * @returns {Promise<{ answer: string|null, chunks: Array }>} answer = null si aucun LLM n'est configuré
 */
async function askAI(question, options = {}) {
    const { context: chunks } = await search(question, { limit: 5, ...options });
    if (chunks.length === 0) return { answer: "L'index est vide : lance npx codetovecto scan.", chunks };
    if (!MODEL) return { answer: null, chunks };

    const response = await fetch(`${BASE_URL}/chat/completions`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {}),
        },
        body: JSON.stringify({
            model: MODEL,
            messages: [
                {
                    role: "system",
                    content: "Tu réponds aux questions sur une base de code. Appuie-toi uniquement sur les extraits fournis "
                        + "et cite les fichiers. Si les extraits ne suffisent pas, dis-le.",
                },
                { role: "user", content: `Extraits de code :\n\n${buildContext(chunks)}\n\nQuestion : ${question}` },
            ],
        }),
        signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) {
        throw new Error(`Le LLM a répondu ${response.status} (${BASE_URL}) : ${(await response.text()).slice(0, 300)}`);
    }
    const data = await response.json();
    const answer = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!answer) throw new Error("Réponse inattendue du LLM : pas de choices[0].message.content");
    return { answer, chunks };
}

if (require.main === module) {
    const question = process.argv.slice(2).join(" ") || "Comment est organisé ce projet ?";
    askAI(question)
        .then(({ answer, chunks }) => {
            console.log(`Question : ${question}\n`);
            chunks.forEach((c, i) => console.log(`[${i + 1}] ${c.score.toFixed(3)}  ${c.path}:${c.startLine}-${c.endLine}  ${c.type} ${c.name}`));
            console.log(answer === null
                ? "\nAucun LLM configuré : définis LLM_MODEL (et LLM_BASE_URL si ce n'est pas Ollama) pour obtenir une réponse."
                : `\n${answer}`);
        })
        .catch((err) => {
            console.error(err.message);
            process.exitCode = 1;
        });
}

module.exports = askAI;
