// src/index.js — API publique : require("codetovecto")
// Chargement paresseux : importer le package ne lance ni la CLI ni le modèle.
module.exports = {
    get search() {
        return require("./search");
    },
    get scan() {
        return require("./core/pipeline").scan;
    },
};
