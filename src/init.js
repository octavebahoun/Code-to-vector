// src/init.js
const fs = require("fs");
const path = require("path");
const chalk = require("chalk");

const templateconfig = path.join(__dirname, "../templates/codetovecto.config.js");
const templateexemple = path.join(__dirname, "../templates/exemple.js");

module.exports = function init({ root = process.cwd() } = {}) {
    const configpath = path.join(root, "codetovecto.config.js");
    const exemplepath = path.join(root, "codetovecto-exemple.js");

    if (fs.existsSync(configpath)) {
        console.log(chalk.yellow("⚠️  codetovecto.config.js existe déjà — ignoré"));
    } else {
        fs.copyFileSync(templateconfig, configpath);
        console.log(chalk.green("✅ codetovecto.config.js généré !"));
    }

    if (fs.existsSync(exemplepath)) {
        console.log(chalk.yellow("⚠️  codetovecto-exemple.js existe déjà — ignoré"));
    } else {
        fs.copyFileSync(templateexemple, exemplepath);
        console.log(chalk.green("✅ codetovecto-exemple.js généré !"));
    }
};
