# Changelog

## 3.0.0

Refonte « local-first » : les embeddings sont calculés sur ta machine. Plus de clé API, et plus aucun appel réseau pendant l'indexation, à part le téléchargement unique du modèle.

### ⚠️ Sécurité : à lire si tu as utilisé la 2.x

La 2.x envoyait chaque morceau de code à OpenRouter pour le vectoriser. Or son masquage des secrets laissait passer la plupart des clés privées :

- Les clés au format PKCS#8 (`-----BEGIN PRIVATE KEY-----`) n'étaient jamais détectées.
- Pour les clés RSA (`-----BEGIN RSA PRIVATE KEY-----`), une grande partie du corps de la clé restait visible : 14 clés sur 20 ont fui pendant nos tests.
- Les jetons récents n'étaient pas masqués : `sk-proj-…`, `ghp_…`, `github_pat_…`, `xox…-` (Slack), `AIza…` (Google).

Ces morceaux de code se retrouvaient aussi dans `codetovecto-output.json`, `codetovecto-lancedb/` et `.codetovecto-cache.json`.

**Tu as scanné avec la 2.x du code qui contenait une clé privée ou un jeton de ce type ? Considère-le comme exposé : révoque-le et remplace-le.** C'est la même chose si ces fichiers ont été commités ou partagés.

La 3.0 masque les blocs PEM en entier, quel que soit leur format (PKCS#1, PKCS#8, EC, OpenSSH…), ainsi que les jetons ci-dessus. Le masquage s'applique au fichier entier avant le découpage, et plus rien ne quitte ta machine.

### Changements cassants

- **Embeddings locaux** avec Transformers.js et `Xenova/all-MiniLM-L6-v2` (384 dimensions). `OPENROUTER_API_KEY` ne sert plus. Les index 2.x ne sont pas compatibles : relance `npx codetovecto scan`.
- **Node.js 22 ou plus.**
- **Une seule base par scan**, choisie avec `--db` : `json` par défaut, `lancedb` ou `chroma`. La 2.x écrivait toujours JSON + LanceDB. LanceDB et Chroma sont désormais facultatifs : `npm i @lancedb/lancedb` ou `npm i chromadb`.
- **`search()` lit le manifeste** `codetovecto-index.json` écrit par `scan`, qui donne la base, l'emplacement et le modèle. L'option `dbPath` disparaît. Chaque résultat gagne les champs `id`, `scope`, `startLine`, `endLine` et `score`.
- **Chunks** : les chemins sont relatifs au projet et les ids s'écrivent `chemin#n`. Les types sont nouveaux : `function`, `method`, `class`, `object`, `call`, `module`, `interface`, `type`, `enum`, `namespace`, `html-*`.
- **`codetovecto-exemple.js`** marche avec n'importe quel serveur compatible OpenAI (Ollama par défaut) grâce à `LLM_BASE_URL`, `LLM_MODEL` et `LLM_API_KEY`. Il n'y a plus de modèle OpenRouter codé en dur.
- Dépendances retirées : `@openrouter/sdk`, `dotenv`, `axios`. `@lancedb/lancedb` devient facultatif.

### Nouveautés

- Option `scan --db json|lancedb|chroma`, ou `db` dans la config. Ajouter une base demande un fichier dans `src/db/` et une ligne dans `src/db/index.js`.
- Commande `codetovecto search "question"` pour vérifier ce que trouvera ton chatbot.
- `init --force` régénère l'exemple. La config n'est jamais écrasée.
- Dans un projet `"type": "module"`, `init` crée des fichiers `.cjs`.
- Le driver de la base et son serveur sont vérifiés **avant** la vectorisation, avec un message qui dit quoi installer ou lancer.

### Découpage

- Une fonction n'est plus répétée dans le chunk de sa classe : 13 chunks sur 39 étaient des doublons.
- Les chunks font au plus 256 tokens, en-tête compris. Le modèle ne tronque donc plus rien en silence.
- Un bloc trop long est coupé par lignes, avec 2 lignes de chevauchement.
- Les noms sont complets (`Classe.méthode`, `app.get /users`, `test "…"`) et le JSDoc fait partie du chunk.
- Le code de haut niveau (imports, constantes) est indexé dans un chunk `module`.
- Un fichier que l'analyseur ne sait pas lire est découpé par lignes au lieu d'être ignoré.

### Corrections

- Les fichiers `.ts`, `.mts` et `.cts` sont enfin scannés, ainsi que `.mjs` et `.cjs`.
- Le cache est vidé tout seul si le modèle, le découpage ou le masquage change.
- Un fichier n'entre dans le cache que si tous ses chunks sont vectorisés. Les échecs sont retentés au scan suivant et la commande renvoie le code de sortie 1.
- `scan --frontend` ne supprime plus le backend de l'index.
- La config n'est plus lue vide dans un projet `"type": "module"`.
- `require("codetovecto")` ne lance plus la CLI.
- Les chemins Windows et les caractères spéciaux sont gérés. `src` n'est plus confondu avec `src-old`.
