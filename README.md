# codetovecto

> Transforme ton projet en base de connaissances vectorielle, prête pour un chatbot IA, **sans clé API et sans envoyer ton code nulle part**.

codetovecto lit ton code et le découpe fonction par fonction grâce à l'AST. Il calcule les embeddings **sur ta machine**, avec un petit modèle local, puis les range dans la base de ton choix : un fichier JSON, LanceDB ou Chroma. Ton chatbot y retrouve ensuite les bons morceaux de code avec `search()`.

- **Local-first** : le modèle est téléchargé une seule fois (≈ 90 Mo). Ensuite, plus aucun appel réseau.
- **Secrets masqués** avant l'indexation : clés privées PEM, jetons AWS, GitHub, Slack, Google, OpenAI, Stripe…
- **Incrémental** : un nouveau scan ne revectorise que les fichiers modifiés.

> Tu viens de la 2.x ? Lis le [CHANGELOG](CHANGELOG.md), en particulier la note de sécurité.

---

## Table des matières

- [Installation](#installation)
- [Démarrage rapide](#démarrage-rapide)
- [Choisir sa base](#choisir-sa-base)
- [Configuration](#configuration)
- [Commandes](#commandes)
- [Utilisation dans ton projet](#utilisation-dans-ton-projet)
- [Ce que ça génère](#ce-que-ça-génère)
- [Comment ça marche](#comment-ça-marche)
- [Fichiers supportés et ignorés](#fichiers-supportés-et-ignorés)

---

## Installation

Il faut **Node.js 22 ou plus**.

```bash
npm install codetovecto
```

L'installation pèse lourd (plusieurs centaines de Mo, surtout le moteur ONNX) : c'est le prix des embeddings locaux. Si tu n'utilises que la CLI, `--save-dev` suffit. Si ton application appelle `search()`, garde codetovecto dans les dépendances normales.

---

## Démarrage rapide

```bash
# 1. Crée la config et l'exemple d'intégration
npx codetovecto init

# 2. Indexe le projet (le modèle est téléchargé au premier lancement)
npx codetovecto scan

# 3. Vérifie ce que trouvera ton chatbot
npx codetovecto search "comment fonctionne le login ?"
```

L'étape 1 crée deux fichiers. Dans un projet en `"type": "module"`, ce sont des `.cjs` :

| Fichier | Rôle |
|---|---|
| `codetovecto.config.js` | les dossiers à indexer, la base, le modèle |
| `codetovecto-exemple.js` | un exemple de chatbot qui répond avec le contexte trouvé |

Ouvre ensuite `codetovecto.config.js` et indique tes dossiers :

```js
module.exports = {
  frontend: "./src",    // supprime la ligne d'un dossier que tu n'as pas
  backend: "./server",
  db: "json",
};
```

---

## Choisir sa base

| Base | À installer | Quand la choisir |
|---|---|---|
| `json` (défaut) | rien | petits et moyens projets, index à versionner ou à embarquer |
| `lancedb` | `npm i @lancedb/lancedb` | gros projets ; base embarquée dans un dossier, sans serveur |
| `chroma` | `npm i chromadb` | tu as déjà un serveur Chroma, ou tu veux en partager un |

La base se choisit dans la config (`db: "lancedb"`) ou au scan (`--db lancedb`). Changer de base ne revectorise rien : les vecteurs viennent du cache.

**Chroma** a besoin de son serveur, au scan comme à la recherche :

```bash
npx chroma run --path ./codetovecto-chroma
npx codetovecto scan --db chroma
```

Chaque projet a sa propre collection, `codetovecto-<nom du dossier>`. codetovecto refuse de remplacer une collection qu'il n'a pas créée, sauf avec `--force`.

---

## Configuration

Toutes les options de `codetovecto.config.js`, avec leur valeur par défaut :

```js
module.exports = {
  frontend: "./src",             // dossiers à indexer
  backend: "./server",

  db: "json",                    // "json" | "lancedb" | "chroma"
  chroma: {
    url: "http://localhost:8000",   // ou la variable d'environnement CHROMA_URL
    collection: "codetovecto-<dossier>",
  },

  embedding: {
    model: "Xenova/all-MiniLM-L6-v2", // tout modèle feature-extraction de Transformers.js
  },
  modelsDir: undefined,          // défaut : ~/.cache/codetovecto/models (ou CODETOVECTO_MODELS_DIR)

  maxTokensPerChunk: 256,        // taille maximale d'un chunk, en tokens du modèle
  overlapLines: 2,               // lignes reprises quand un bloc trop long est coupé
  minLines: 5,                   // taille minimale d'un chunk : lignes de vrai code…
  minCharacters: 120,            // … et caractères
  maxFileSizeKB: 512,            // fichiers plus gros ignorés

  extensions: [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".html"],
  ignoreDirs: ["node_modules", "dist", ".git", "build", ".next", "coverage"],
  ignoreFiles: ["*.min.js", "*.d.ts", "*.d.mts", "*.d.cts", "codetovecto.config.*", "codetovecto-exemple.*"],
  ignore: [],                    // motifs glob à ignorer en plus, ex. ["**/*.stories.js"]
};
```

Changer de modèle, ou une option de découpage, vide le cache : tout est revectorisé au scan suivant.

---

## Commandes

### `codetovecto init [--force]`

Crée la config et l'exemple. `--force` régénère l'exemple. La config n'est jamais écrasée.

### `codetovecto scan [options]`

Scanne, découpe, vectorise et indexe le projet.

| Option | Description | Défaut |
|---|---|---|
| `--frontend` / `--backend` | indexer un seul dossier (les autres restent dans l'index) | les deux |
| `--db <base>` | `json`, `lancedb` ou `chroma` | `db` de la config, sinon `json` |
| `--output <fichier>` | fichier de l'index JSON | `codetovecto-output.json` |
| `--lancedb <dossier>` | dossier de l'index LanceDB | `codetovecto-lancedb` |
| `--chroma-url <url>` | serveur Chroma | `http://localhost:8000` |
| `--force` | ignorer le cache et tout revectoriser | — |

Le code de sortie vaut 1 si un fichier n'a pas pu être vectorisé. Ce fichier est retenté au scan suivant.

### `codetovecto search "question" [--limit n] [--json]`

Affiche les chunks les plus proches de la question, avec leur score et leurs lignes. `--json` donne le résultat brut, pour un script.

---

## Utilisation dans ton projet

```js
const search = require("codetovecto/search");

const { context } = await search("comment fonctionne le login ?", { limit: 5 });
```

`search()` lit le manifeste écrit par `scan`. Il interroge donc la bonne base, avec le modèle qui a construit l'index. Il n'écrit rien dans la console de ton application.

| Option | Description | Défaut |
|---|---|---|
| `root` | dossier du projet indexé | dossier courant |
| `limit` | nombre de résultats | `5` |
| `verbose` | afficher le chargement du modèle | `false` |

Résultat :

```js
{
  question: "comment fonctionne le login ?",
  context: [
    {
      id: "src/services/auth.js#2",
      name: "handleLogin",
      type: "function",
      file: "auth.js",
      path: "src/services/auth.js",
      scope: "frontend",
      startLine: 12,
      endLine: 38,
      code: "export async function handleLogin(email, password) { … }",
      score: 0.62,               // similarité cosinus, du plus proche au plus lointain
    },
    // …
  ],
}
```

Sans index, `search()` lève une erreur de code `CODETOVECTO_NO_INDEX`.

### Brancher un LLM

`codetovecto-exemple.js` envoie la question et le contexte trouvé à n'importe quel serveur compatible OpenAI : Ollama, LM Studio, vLLM, un service en ligne…

```bash
# Avec Ollama en local
LLM_MODEL=llama3.2 node codetovecto-exemple.js "comment fonctionne le login ?"

# Avec un autre serveur
LLM_BASE_URL=https://ton-serveur/v1 LLM_MODEL=… LLM_API_KEY=… node codetovecto-exemple.js "…"
```

Ces variables peuvent aussi aller dans un fichier `.env`. Sans `LLM_MODEL`, l'exemple affiche seulement les chunks trouvés.

---

## Ce que ça génère

| Fichier | Rôle | À versionner ? |
|---|---|---|
| `codetovecto-output.json` (`json`) | l'index : un chunk par ligne, avec son vecteur | si ton app embarque l'index |
| `codetovecto-lancedb/` (`lancedb`) | l'index LanceDB | idem |
| `codetovecto-chroma/` (`chroma`) | les données du serveur Chroma, s'il est lancé avec ce dossier | non |
| `codetovecto-index.json` | le manifeste : base, emplacement, modèle ; lu par `search()` | avec l'index |
| `.codetovecto-cache.json` | le cache des vecteurs déjà calculés | non |

Un scan **remplace** tout l'index. Si le scan échoue, l'index précédent et son manifeste restent intacts.

---

## Comment ça marche

```
npx codetovecto scan
   │
   ├─ vérifie la base (driver installé ? serveur joignable ?)
   ├─ liste les fichiers (dossiers et motifs ignorés retirés)
   ├─ cache : un fichier dont le contenu n'a pas changé est repris tel quel
   ├─ découpe chaque nouveau fichier :
   │     analyse (Babel pour JS/TS, node-html-parser pour HTML)
   │     → masquage des secrets
   │     → « émettre ou descendre » : une fonction, une classe ou une méthode qui tient
   │       dans 256 tokens devient un chunk entier ; sinon on descend dans ses sous-parties
   │     → un bloc encore trop long est coupé par lignes (2 lignes de chevauchement)
   ├─ vectorise en local, par lots (Transformers.js)
   └─ écrit l'index dans la base choisie, puis le manifeste

search("question") → vecteur de la question → similarité cosinus → chunks les plus proches
```

Chaque chunk est vectorisé avec un en-tête comme `// src/services/auth.js · method AuthService.login`, qui donne au modèle le contexte du fichier.

---

## Fichiers supportés et ignorés

**Supportés :** `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, `.cts`, `.html`.

**Ignorés par défaut :**

- les dossiers `node_modules`, `dist`, `.git`, `build`, `.next` et `coverage` ;
- les fichiers `*.min.js`, `*.d.ts`, `*.d.mts`, `*.d.cts`, `codetovecto.config.*` et `codetovecto-exemple.*` ;
- les fichiers de plus de 512 Ko.

---

## Auteur

Octave Précieux Mahunan BAHOUN HOUTOUKPE

- GitHub : https://github.com/octavebahoun
- LinkedIn : https://www.linkedin.com/in/octave-précieux-mahunan-bahoun-houtoukpe-b9114b337/

Bugs, idées, collaboration : https://github.com/octavebahoun/Code-to-vector/issues

## Licence

MIT
