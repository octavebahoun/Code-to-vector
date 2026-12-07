// src/config/defaults.js

module.exports = {
  // Extensions scannées (seules celles qui ont un parser sont retenues)
  extensions: [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".html"],

  // Taille maximale d'un chunk, en tokens du modèle, en-tête compris
  // (256 = longueur d'entraînement de MiniLM ; au-delà, le modèle tronquerait sans prévenir)
  maxTokensPerChunk: 256,

  // Lignes reprises d'un morceau à l'autre quand un bloc trop long est coupé
  overlapLines: 2,

  // Dossiers à ignorer
  ignoreDirs: ["node_modules", "dist", ".git", "build", ".next", "coverage"],

  // Fichiers à ignorer (fichiers générés et fichiers de codetovecto)
  ignoreFiles: ["*.min.js", "*.d.ts", "*.d.mts", "*.d.cts", "codetovecto.config.*", "codetovecto-exemple.*"],

  // Taille minimale d'un chunk, en lignes et caractères de vrai code (lignes vides non comptées)
  minLines: 5,
  minCharacters: 120,

  // Fichiers plus gros ignorés (bundles, fichiers générés)
  maxFileSizeKB: 512,
};
