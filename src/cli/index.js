// src/cli/index.js
const { Command } = require("commander");
const pkg = require("../../package.json");
const logger = require("../utils/logger");

function buildProgram() {
    const program = new Command();

    program
        .name("codetovecto")
        .description("Transforme ton projet en base de connaissances vectorielle locale")
        .version(pkg.version);

    program
        .command("scan")
        .description("Scanner, découper, vectoriser et exporter le projet")
        .option("--frontend", "Scanner uniquement le frontend")
        .option("--backend", "Scanner uniquement le backend")
        .option("--fullstack", "Scanner frontend + backend (par défaut)")
        .option("--output <path>", "Chemin export JSON", "codetovecto-output.json")
        .option("--lancedb <path>", "Chemin export LanceDB", "codetovecto-lancedb")
        .option("--force", "Ignorer le cache et tout revectoriser")
        .action(async function(options) {
            // Chargements à la demande : --help et --version restent instantanés
            const { loadConfig } = require("../config/load");
            const { scan } = require("../core/pipeline");

            const root = process.cwd();
            const { file, config, empty } = loadConfig(root);

            if (!file) {
                throw new Error("codetovecto.config.js introuvable — lance d'abord : codetovecto init");
            }
            if (empty) {
                logger.warn("La config est vide. Si ton projet est en \"type\": \"module\", renomme-la en codetovecto.config.cjs");
            }

            const result = await scan({
                root,
                config,
                flags: { frontend: options.frontend, backend: options.backend },
                output: options.output,
                lancedb: options.lancedb,
                force: options.force,
            });
            if (result.failed.length > 0) process.exitCode = 1;
        });

    program
        .command("init")
        .description("Initialiser la config du projet")
        .action(function() {
            require("../init")({ root: process.cwd() });
        });

    return program;
}

/** Point d'entrée de la CLI : ne lève jamais, positionne process.exitCode en cas d'erreur. */
async function run(argv = process.argv) {
    try {
        await buildProgram().parseAsync(argv);
    } catch (err) {
        logger.error(err && err.message ? err.message : String(err));
        process.exitCode = 1;
    }
}

module.exports = { run, buildProgram };
