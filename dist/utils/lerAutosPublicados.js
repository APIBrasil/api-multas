"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.lerAutosPublicados = void 0;
const diarioMG_1 = require("./diarioMG");
// Cada link abre o PDF de uma edição inteira, mesmo quando a referência aponta para uma página.
const leiturasSimultaneas = 2;
const tempoDeLeitura = 15000;
async function lerPagina(browser, referencia, placa) {
    if (!referencia.url)
        return {};
    const pagina = await browser.newPage();
    try {
        const resposta = await pagina.goto(referencia.url, { waitUntil: 'domcontentloaded', timeout: tempoDeLeitura });
        if (!(resposta === null || resposta === void 0 ? void 0 : resposta.ok()))
            return {};
        const seletor = `[data-page-number="${referencia.pagina}"][data-loaded="true"] .textLayer span`;
        await pagina.waitForSelector(seletor, { timeout: tempoDeLeitura });
        const trechos = await pagina.$$eval(seletor, (elementos) => elementos.map(elemento => {
            const { x, y, width, height } = elemento.getBoundingClientRect();
            return { texto: elemento.textContent || '', x, y, largura: width, altura: height };
        }));
        const aitsDetran = (0, diarioMG_1.extrairAitsDetranMG)(trechos.map(t => t.texto).join(' '), placa);
        const chassis = (0, diarioMG_1.extrairChassisDiarioMG)(trechos, placa);
        return chassis.length ? { aitsDetran, chassis } : { aitsDetran };
    }
    catch (_a) {
        // A referência continua válida quando o leitor de PDF falha ou a edição só contém imagens.
        return {};
    }
    finally {
        await pagina.close();
    }
}
async function lerAutosPublicados(browser, referencias, placa) {
    const publicacoes = [];
    for (let i = 0; i < referencias.length; i += leiturasSimultaneas) {
        const lote = referencias.slice(i, i + leiturasSimultaneas);
        const lidas = await Promise.all(lote.map(async (ref) => ({
            ...ref, ...await lerPagina(browser, ref, placa),
        })));
        publicacoes.push(...lidas);
    }
    return publicacoes;
}
exports.lerAutosPublicados = lerAutosPublicados;
