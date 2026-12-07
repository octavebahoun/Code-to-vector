// src/utils/logger.js
const chalk = require("chalk");

// CLI : infos sur stdout, avertissements et erreurs sur stderr
const consoleLogger = {
  info: (msg) => console.log(chalk.blue("[INFO]"), msg),
  warn: (msg) => console.error(chalk.yellow("[WARN]"), msg),
  error: (msg) => console.error(chalk.red("[ERROR]"), msg),
};

// Bibliothèque (search() dans l'app de l'utilisateur) : aucun log
const silentLogger = {
  info() {},
  warn() {},
  error() {},
};

module.exports = { ...consoleLogger, consoleLogger, silentLogger };
