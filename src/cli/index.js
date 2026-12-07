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
        .command("search")
        .description("Chercher dans l'index du projet (pour vérifier ce que trouvera ton chatbot)")
        .argument("<question>", "la question, entre guillemets")
        .option("--limit <n>", "nombre de résultats", "5")
        .option("--json", "résultat brut en JSON (pour un script)")
        .action(async function(question, options) {
            const limit = Number.parseInt(options.limit, 10);
            if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit attend un nombre entier positif");

            const search = require("../search");
            const result = await search(question, { root: process.cwd(), limit, verbose: !options.json });
            if (options.json) {
                console.log(JSON.stringify(result, null, 2));
                return;
            }
            if (result.context.length === 0) {
                console.log("Aucun résultat : l'index est vide.");
                return;
            }
            const chalk = require("chalk");
            result.context.forEach((hit, i) => {
                console.log(`\n${i + 1}. ${chalk.green(hit.score.toFixed(3))}  ${chalk.bold(`${hit.path}:${hit.startLine}-${hit.endLine}`)}  ${hit.type} ${hit.name}`);
                const preview = hit.code.split("\n").filter((line) => line.trim()).slice(0, 3);
                for (const line of preview) console.log(chalk.gray(`     ${line.slice(0, 110)}`));
            });
        });

    program
        .command("init")
        .description("Créer la config et l'exemple d'intégration dans le projet")
        .option("--force", "Régénérer l'exemple (la config n'est jamais écrasée)")
        .action(function(options) {
            require("../init")({ root: process.cwd(), force: options.force });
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
