#!/usr/bin/env node
// process.exit() explicite : certains drivers (serveur Chroma, threads onnxruntime) gardent le processus en vie.
require("../src/cli")
    .run(process.argv)
    .then(() => process.exit());
