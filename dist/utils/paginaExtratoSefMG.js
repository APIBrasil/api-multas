"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adaptarPaginaExtratoSefMG = void 0;
function adaptarPaginaExtratoSefMG(pagina) {
    return {
        $eval: (seletor, ler) => pagina.$eval(seletor, ler),
        $$eval: (seletor, ler, argumento) => pagina.$$eval(seletor, ler, argumento),
        click: seletor => pagina.click(seletor),
        waitForSelector: (seletor, { timeout }) => pagina.waitForSelector(seletor, { state: 'visible', timeout }),
    };
}
exports.adaptarPaginaExtratoSefMG = adaptarPaginaExtratoSefMG;
