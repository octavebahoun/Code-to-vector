// codetovecto.config — doc : https://github.com/octavebahoun/Code-to-vector#configuration
module.exports = {
    // Dossiers à indexer (supprime la ligne d'un dossier que tu n'as pas)
    frontend: "./src",
    backend: "./server",

    // Base vectorielle :
    //   "json"    un fichier, rien à installer (défaut)
    //   "lancedb" npm i @lancedb/lancedb
    //   "chroma"  npm i chromadb, puis lance le serveur : npx chroma run --path ./codetovecto-chroma
    db: "json",

    // Modèle d'embedding local, téléchargé une seule fois (≈ 90 Mo) dans ~/.cache/codetovecto/models
    embedding: {
        model: "Xenova/all-MiniLM-L6-v2",
    },

    // ----- Options avancées (valeurs par défaut) -----
    // chroma: { url: "http://localhost:8000", collection: "codetovecto-<dossier du projet>" },
    // maxTokensPerChunk: 256,   // taille maximale d'un chunk, en tokens du modèle
    // overlapLines: 2,          // lignes reprises quand un bloc trop long est coupé
    // minLines: 5,              // taille minimale d'un chunk : lignes de vrai code…
    // minCharacters: 120,       // … et caractères
    // maxFileSizeKB: 512,       // fichiers plus gros ignorés (bundles, fichiers générés)
    // ignore: ["**/*.stories.js"], // motifs glob à ignorer en plus des défauts
    // modelsDir: "/chemin/vers/les/modeles",
};
