// src/cli/index.js
const { program } = require("commander");
const pipeline = require("../core/pipeline");
const logger = require("../utils/logger");
const { loadConfig } = require("../config/load");

program
    .name("codetovecto")
    .description("Scan your project and generate a vectorial knowledge base")
    .version("2.0.0");

program
    .command("scan")
    .option("--frontend", "Scanner uniquement le frontend")
    .option("--backend", "Scanner uniquement le backend")
    .option("--fullstack", "Scanner frontend + backend")
    .option("--output <path>", "Chemin export JSON", "codetovecto-output.json")
    .option("--lancedb <path>", "Chemin export LanceDB", "codetovecto-lancedb")
    .action(async function(options) {
        const root = process.cwd();
        const { file, config, empty } = loadConfig(root);

        if (!file) {
            logger.error("codetovecto.config.js introuvable — lance d'abord : codetovecto init");
            process.exit(1);
        }
        if (empty) {
            logger.warn("La config est vide. Si ton projet est en \"type\": \"module\", renomme-la en codetovecto.config.cjs");
        }

        let folders = [];

        if (options.frontend) folders = [config.frontend];
        else if (options.backend) folders = [config.backend];
        else folders = [config.frontend, config.backend];

        await pipeline(folders, { ...options, root, config });
    });

program
    .command("init")
    .description("Initialiser la config du projet")
    .action(function() {
        require("../init")({ root: process.cwd() });
    });

program.parse(process.argv);
