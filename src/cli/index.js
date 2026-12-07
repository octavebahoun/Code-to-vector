// src/cli/index.js
const { Command, Option } = require("commander");
const pkg = require("../../package.json");
const logger = require("../utils/logger");
const { DB_NAMES } = require("../db");

function buildProgram() {
    const program = new Command();

    program
        .name("codetovecto")
        .description("Transforme ton projet en base de connaissances vectorielle locale")
        .version(pkg.version);

    program
        .command("scan")
        .description("Scanner, découper, vectoriser et indexer le projet")
        .option("--frontend", "Scanner uniquement le frontend")
        .option("--backend", "Scanner uniquement le backend")
        .option("--fullstack", "Scanner frontend + backend (par défaut)")
        .addOption(new Option("--db <base>", "Base vectorielle (défaut : db dans la config, sinon json)").choices(DB_NAMES))
        .option("--output <fichier>", "Index JSON (défaut : codetovecto-output.json)")
        .option("--lancedb <dossier>", "Index LanceDB (défaut : codetovecto-lancedb)")
        .option("--chroma-url <url>", "Serveur Chroma (défaut : http://localhost:8000)")
        .option("--force", "Ignorer le cache et tout revectoriser (remplace aussi une collection Chroma étrangère)")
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
                db: options.db,
                cli: { output: options.output, lancedb: options.lancedb, chromaUrl: options.chromaUrl },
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
