"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sefMG = exports.abrirExtratoSefMG = exports.descreverErroSefMG = void 0;
const extratoSefMG_1 = require("./extratoSefMG");
const paginaExtratoSefMG_1 = require("./paginaExtratoSefMG");
const limiteNavegadores_1 = require("./limiteNavegadores");
// O TypeScript 4.9 não resolve os exports ESM do wrapper; o Node 22.15+ consegue carregá-lo via require.
const { Camoufox } = require('camoufox');
const portal = new URL('https://veiculosmg.fazenda.mg.gov.br/buscar-renavam/');
const prazo = 45000;
const campo = 'form input#outlined-basic';
const consultasSef = (0, limiteNavegadores_1.criarLimitadorNavegadores)(1);
class FalhaSefMG extends Error {
    constructor(code, message, status) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function indisponivel() {
    return new FalhaSefMG('MG_SEF_INDISPONIVEL', 'A SEF-MG não disponibilizou a consulta fiscal.', 502);
}
function verificacao() {
    return new FalhaSefMG('MG_SEF_VERIFICACAO', 'A SEF-MG exige verificação para liberar a consulta fiscal.', 503);
}
function descreverErroSefMG(erro) {
    if (erro instanceof FalhaSefMG)
        return { code: erro.code, status: erro.status, message: erro.message };
    if (erro instanceof Error && 'code' in erro && erro.code === 'MG_SEF_EXTRATO_INVALIDO') {
        return { code: 'MG_SEF_EXTRATO_INVALIDO', status: 502, message: 'A SEF-MG não apresentou um extrato fiscal reconhecido.' };
    }
    const { code, status, message } = indisponivel();
    return { code, status, message };
}
exports.descreverErroSefMG = descreverErroSefMG;
async function botaoComTexto(pagina, seletor, titulo) {
    const encontrados = [];
    for (const botao of await pagina.$$(seletor)) {
        const corresponde = await botao.evaluate((el, nome) => el.getClientRects().length > 0 && el.innerText.trim().toUpperCase() === nome, titulo);
        if (corresponde)
            encontrados.push(botao);
    }
    if (encontrados.length > 1)
        throw indisponivel();
    return encontrados[0];
}
async function exigeVerificacao(pagina, incluirWidget = false) {
    if (incluirWidget && pagina.frames().some(frame => frame.url().startsWith('https://challenges.cloudflare.com/')))
        return true;
    return pagina.$eval('body', (body) => /confirme que voc[êe] [ée] humano|verifi(?:que|car) (?:se|que) voc[êe] [ée] humano|verify (?:that )?you are human/i.test(body.innerText)).catch(() => false);
}
async function falhaDeAcesso(pagina) {
    return await exigeVerificacao(pagina, true) ? verificacao() : indisponivel();
}
/** Percorre só o formulário público, inclusive quando a página bloqueia o envio. */
async function abrirExtratoSefMG(pagina, renavam, endereco, opcoes = {}) {
    var _a;
    const tempo = (_a = opcoes.prazo) !== null && _a !== void 0 ? _a : prazo;
    const origem = endereco.origin;
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(endereco.hostname) && endereco.protocol === 'http:';
    if ((!local && origem !== portal.origin) || endereco.pathname !== portal.pathname || endereco.search || endereco.hash ||
        endereco.username || endereco.password || !/^\d{11}$/.test(renavam))
        throw indisponivel();
    // Um redirecionamento 307/308 também pode reenviar o corpo de um formulário.
    await pagina.route('**/*', async (rota) => {
        const req = rota.request();
        const principal = req.isNavigationRequest() && req.frame() === pagina.mainFrame();
        const destino = new URL(req.url());
        try {
            if (principal && destino.origin !== origem)
                return await rota.abort();
            // O Playwright não reintercepta cada salto: até um redirect local pode depois reenviar dados a outra origem.
            if (principal && (req.method() !== 'GET' || destino.search)) {
                const resposta = await rota.fetch({ maxRedirects: 0, timeout: tempo });
                if (resposta.status() >= 300 && resposta.status() < 400)
                    return await rota.abort();
                return await rota.fulfill({ response: resposta });
            }
            await rota.continue();
        }
        catch (_a) {
            await rota.abort().catch(() => undefined);
        }
    });
    const resposta = await pagina.goto(endereco.href, { waitUntil: 'domcontentloaded', timeout: tempo })
        .catch(() => { throw indisponivel(); });
    if (new URL(pagina.url()).origin !== origem)
        throw indisponivel();
    if (!(resposta === null || resposta === void 0 ? void 0 : resposta.ok()))
        throw await falhaDeAcesso(pagina);
    try {
        await pagina.waitForSelector(campo, { state: 'visible', timeout: tempo });
    }
    catch (_b) {
        throw await falhaDeAcesso(pagina);
    }
    const cookies = await botaoComTexto(pagina, 'button', 'ACEITAR COOKIES ESSENCIAIS');
    if (cookies)
        await cookies.click();
    if (new URL(pagina.url()).origin !== origem)
        throw indisponivel();
    const identificado = await pagina.$eval(campo, (el) => !el.disabled && !el.readOnly && !el.value &&
        [...el.labels].some((label) => /renavam/i.test(label.innerText)));
    if (!identificado)
        throw indisponivel();
    await pagina.locator(campo).pressSequentially(renavam, { delay: 50 });
    await pagina.locator(campo).press('Tab');
    const seletor = 'form:has(input#outlined-basic) button[type="submit"]';
    const consultar = await botaoComTexto(pagina, seletor, 'CONSULTAR');
    if (!consultar)
        throw indisponivel();
    const limite = Date.now() + tempo;
    while (true) {
        if (new URL(pagina.url()).origin !== origem)
            throw indisponivel();
        const verificando = await exigeVerificacao(pagina);
        const estado = await consultar.evaluate((el, esperado) => {
            var _a;
            return ({
                apto: !el.disabled && el.getAttribute('aria-disabled') !== 'true',
                destino: el.getAttribute('formaction') ? el.formAction : el.form.action,
                alvo: el.getAttribute('formtarget') || el.form.target,
                corresponde: ((_a = el.form.querySelector('input#outlined-basic')) === null || _a === void 0 ? void 0 : _a.value) === esperado,
            });
        }, renavam);
        const destino = new URL(estado.destino);
        if (!estado.corresponde || destino.origin !== origem ||
            ![portal.pathname, '/resultado-renavam/'].includes(destino.pathname) ||
            (estado.alvo && estado.alvo !== '_self'))
            throw indisponivel();
        if (estado.apto && !verificando)
            break;
        if (Date.now() >= limite)
            throw await falhaDeAcesso(pagina);
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    try {
        const [retorno] = await Promise.all([
            pagina.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: tempo }), consultar.click(),
        ]);
        if (retorno && !retorno.ok())
            throw indisponivel();
    }
    catch (_c) {
        throw await falhaDeAcesso(pagina);
    }
    const url = new URL(pagina.url());
    if (url.origin !== origem || url.pathname.replace(/\/$/, '') !== '/resultado-renavam')
        throw indisponivel();
}
exports.abrirExtratoSefMG = abrirExtratoSefMG;
exports.sefMG = {
    async consultar(placa, renavam) {
        return consultasSef.executar(() => limiteNavegadores_1.navegadoresPublicos.executar(() => {
            const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux';
            return (0, limiteNavegadores_1.usarContextoIsolado)(() => Camoufox({ headless: true, os, humanize: false }), async (contexto) => {
                const pagina = await contexto.newPage();
                await abrirExtratoSefMG(pagina, renavam, portal);
                return (0, extratoSefMG_1.lerExtratoSefMG)((0, paginaExtratoSefMG_1.adaptarPaginaExtratoSefMG)(pagina), placa, renavam);
            });
        }));
    },
};
