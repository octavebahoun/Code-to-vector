// src/config/defaults.js

module.exports = {
  // Extensions scannées (seules celles qui ont un parser sont retenues)
  extensions: [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".html"],

  // Limite tokens par chunk
  maxTokensPerChunk: 512,

  // Dossiers à ignorer
  ignoreDirs: ["node_modules", "dist", ".git", "build", ".next", "coverage"],

  // Fichiers à ignorer (fichiers générés et fichiers de codetovecto)
  ignoreFiles: ["*.min.js", "*.d.ts", "*.d.mts", "*.d.cts", "codetovecto.config.*", "codetovecto-exemple.*"],

  // Taille minimale pour un chunk (filtrage préventif)
  minLines: 5,
  minCharacters: 120,

  // Fichiers plus gros ignorés (bundles, fichiers générés)
  maxFileSizeKB: 512,
};
