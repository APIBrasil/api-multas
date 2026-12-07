"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.situacaoMultaUberlandia = exports.descreverErroSituacaoMultaUberlandia = void 0;
const limiteNavegadores_1 = require("./limiteNavegadores");
const puppeteer_1 = __importDefault(require("puppeteer"));
const respostaDebitosMG_1 = require("./respostaDebitosMG");
const diarioUberlandia_1 = require("./diarioUberlandia");
const serviceUrl = 'https://municipiouberlandia.webgctsistemas.com.br/?id=012801';
const timeout = 15000;
const prefixo = 'ctl00_ContentPlaceHolder1_dlGrid_';
const camposDaMulta = ['txtPlaca', 'txtNroAuto', 'txtSituacao', 'TextBox5', 'TextBox7', 'TextBox6', 'TextBox15', 'TextBox8', 'TextBox9', 'TextBox14'];
class FalhaSituacao extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function mudou() {
    return new FalhaSituacao('UBERLANDIA_SITUACAO_CHANGED', 'O portal não apresentou uma multa completa e correspondente aos identificadores informados.');
}
function indisponivel() {
    return new FalhaSituacao('UBERLANDIA_SITUACAO_UNAVAILABLE', 'Não foi possível concluir a consulta pública de situação da multa de Uberlândia.');
}
function descreverErroSituacaoMultaUberlandia(error) {
    const falha = error instanceof FalhaSituacao ? error : error instanceof Error && error.name === 'TimeoutError'
        ? new FalhaSituacao('UBERLANDIA_SITUACAO_TIMEOUT', 'O portal de Uberlândia não concluiu a consulta no prazo esperado.', 504)
        : indisponivel();
    return { status: falha.status, code: falha.code, message: falha.message };
}
exports.descreverErroSituacaoMultaUberlandia = descreverErroSituacaoMultaUberlandia;
function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
function origemDaConsulta() {
    const url = new URL(process.env.MG_UBERLANDIA_SITUACAO_URL || serviceUrl);
    const oficial = url.origin === new URL(serviceUrl).origin;
    const local = ['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if ((!oficial && !local) || url.username || url.password || url.hash)
        throw mudou();
    return url;
}
async function verificarControles(page, origem, telaInicial = false) {
    if (new URL(page.url()).origin !== origem)
        throw mudou();
    const captcha = await page.$$eval('iframe,[id*="captcha"],[class*="captcha"],input[name*="captcha"]', (elementos) => elementos.some(elemento => elemento.getClientRects().length > 0 &&
        (elemento.tagName !== 'IFRAME' || /captcha/i.test((elemento.src || '') + (elemento.title || '')))));
    if (captcha)
        throw new FalhaSituacao('UBERLANDIA_SITUACAO_CAPTCHA_REQUIRED', 'O portal de Uberlândia exige verificação humana.', 503);
    const login = await page.$$eval('input[type="password"]', (elementos) => elementos.some(elemento => elemento.getClientRects().length > 0));
    if (!telaInicial && login)
        throw new FalhaSituacao('UBERLANDIA_SITUACAO_LOGIN_REQUIRED', 'O portal de Uberlândia exige autenticação para continuar.', 503);
}
async function linkVisivel(page, texto, contexto) {
    const encontrados = [];
    for (const link of await page.$$('a')) {
        const dados = await link.evaluate((elemento) => {
            var _a;
            return ({
                visivel: elemento.getClientRects().length > 0, texto: elemento.innerText || '', contexto: ((_a = elemento.parentElement) === null || _a === void 0 ? void 0 : _a.innerText) || '',
            });
        });
        if (dados.visivel && normalizar(dados.texto).replace(/^»\s*/, '') === texto &&
            (!contexto || normalizar(dados.contexto).includes(contexto)))
            encontrados.push(link);
    }
    if (encontrados.length > 1)
        throw mudou();
    return encontrados[0];
}
async function validarDestino(page, elemento, origem) {
    const destino = await elemento.evaluate((el) => {
        var _a;
        return ({
            href: el.getAttribute('href'), action: (_a = (el.form || el.closest('form'))) === null || _a === void 0 ? void 0 : _a.getAttribute('action'),
        });
    });
    for (const valor of [destino.href, destino.action]) {
        if (!valor || valor.startsWith('javascript:') || valor.startsWith('#'))
            continue;
        const url = new URL(valor, page.url());
        if (url.origin !== origem || url.username || url.password)
            throw mudou();
    }
}
async function clicarNavegando(page, elemento, origem) {
    await validarDestino(page, elemento, origem);
    const [resposta] = await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout }), elemento.click(),
    ]);
    if (!(resposta === null || resposta === void 0 ? void 0 : resposta.ok()))
        throw indisponivel();
    await verificarControles(page, origem);
}
async function lerResultado(page, placa, ait, nic) {
    const seletor = camposDaMulta.map(nome => `input[id^="${prefixo}"][id$="_${nome}"]`).join(',');
    const campos = await page.$$eval(seletor, (elementos) => elementos
        .filter(elemento => elemento.getClientRects().length > 0)
        .map(elemento => ({ id: elemento.id, valor: elemento.value, protegido: Boolean(elemento.readOnly || elemento.disabled) })));
    const vazio = await page.$eval('body', (elemento) => elemento.innerText.split(/\n+/)
        .some(linha => /^não foi localizado nenhum registro para o critério informado[.!]?$/i.test(linha.trim())));
    if (!campos.length) {
        if (vazio)
            return undefined;
        throw mudou();
    }
    if (vazio)
        throw mudou();
    const linhas = new Set(campos.map(campo => { var _a; return (_a = /^ctl00_ContentPlaceHolder1_dlGrid_ctl\d+_/.exec(campo.id)) === null || _a === void 0 ? void 0 : _a[0]; }));
    if (linhas.size !== 1 || linhas.has(undefined))
        throw mudou();
    const inicio = [...linhas][0];
    const valores = new Map();
    for (const campo of campos) {
        const nome = campo.id.slice(inicio.length);
        if (valores.has(nome) || !campo.protegido)
            throw mudou();
        valores.set(nome, campo.valor.trim());
    }
    if (camposDaMulta.some(nome => !valores.has(nome)))
        throw mudou();
    const campo = (nome) => valores.get(nome);
    if (campo('txtPlaca').toUpperCase().replace('-', '') !== placa || campo('txtNroAuto').toUpperCase() !== ait ||
        normalizar(campo('TextBox9')) !== 'uberlandia')
        throw mudou();
    const data = campo('TextBox6');
    let hora = campo('TextBox15');
    const local = campo('TextBox8') || null;
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(data) || (hora && !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(hora)))
        throw mudou();
    // No detalhe NIC, zero sem local é o padrão do formulário, não uma hora confirmada.
    if (nic && !local && /^00:00(?::00)?$/.test(hora))
        hora = '';
    const dataHoraMulta = (0, respostaDebitosMG_1.dataInformada)(data + (hora ? ` ${hora}` : ''));
    if (!dataHoraMulta)
        throw mudou();
    const codigo = campo('TextBox5');
    const descricao = campo('TextBox7');
    if (!codigo || !descricao || !campo('txtSituacao'))
        throw mudou();
    const dinheiro = campo('TextBox14');
    if (dinheiro && !/^(?:R\$\s*)?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/.test(dinheiro))
        throw mudou();
    const valor = dinheiro ? Number(dinheiro.replace(/^R\$\s*/, '').replace(/\./g, '').replace(',', '.')) : null;
    if (valor !== null && !Number.isFinite(valor))
        throw mudou();
    const rotulo = normalizar(campo('txtSituacao'));
    const situacao = rotulo === 'multa paga' ? 'paga' :
        ['multa a pagar', 'multa em aberto', 'em aberto'].includes(rotulo) ? 'em_aberto' : 'desconhecida';
    return { situacao, ocorrencia: {
            dataHoraMulta, dataVencimento: null, descricao: `${codigo} - ${descricao}`, fonte: diarioUberlandia_1.fonteSettranUberlandia,
            identificador: ait, linhaDigitavel: null, local, uf: 'MG', valor,
        } };
}
class SituacaoMultaUberlandia {
    async consultar(entradaPlaca, renavam, entradaAit) {
        if (typeof entradaPlaca !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entradaPlaca.trim()) ||
            typeof renavam !== 'string' || !/^\d{9,11}$/.test(renavam) ||
            typeof entradaAit !== 'string' || !/^[A-Z0-9]{5,20}$/i.test(entradaAit.trim()))
            throw mudou();
        const placa = entradaPlaca.trim().toUpperCase().replace('-', '');
        const ait = entradaAit.trim().toUpperCase();
        const url = origemDaConsulta();
        return limiteNavegadores_1.navegadoresPublicos.executar(async () => {
            const browser = await puppeteer_1.default.launch({ headless: 'new', timeout });
            try {
                const page = await browser.newPage();
                page.setDefaultTimeout(timeout);
                await page.setCacheEnabled(false);
                const session = await page.target().createCDPSession();
                await session.send('Page.setDownloadBehavior', { behavior: 'deny' });
                let falha;
                await page.setRequestInterception(true);
                page.on('request', request => {
                    if (new URL(request.url()).origin !== url.origin && !request.url().startsWith('data:')) {
                        if (request.isNavigationRequest() && request.frame() === page.mainFrame())
                            falha = mudou();
                        void request.abort();
                    }
                    else
                        void request.continue();
                });
                page.on('response', response => {
                    if (response.request().isNavigationRequest() && response.request().frame() === page.mainFrame() && response.status() >= 400)
                        falha = indisponivel();
                });
                const resposta = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout });
                if (!(resposta === null || resposta === void 0 ? void 0 : resposta.ok()))
                    throw indisponivel();
                await verificarControles(page, url.origin, true);
                const publico = await linkVisivel(page, 'clique aqui', 'para consulta sem login');
                if (!publico)
                    throw mudou();
                await clicarNavegando(page, publico, url.origin);
                const campos = { txtLoginProtocoloOnlinePlaca: placa, txtLoginProtocoloOnlineRenavam: renavam, txtLoginProtocoloOnlineAutoInfracao: ait };
                for (const [id, valor] of Object.entries(campos)) {
                    if (!await page.$(`#${id}`))
                        throw mudou();
                    await page.type(`#${id}`, valor);
                }
                await verificarControles(page, url.origin);
                const acesso = await page.$('#btnAcessoProtocoloOnline');
                if (!acesso)
                    throw mudou();
                await clicarNavegando(page, acesso, url.origin);
                const home = page.url();
                const multa = await linkVisivel(page, 'multa');
                const multaNic = await linkVisivel(page, 'multa nic');
                if (!multa && !multaNic)
                    throw mudou();
                await clicarNavegando(page, multa || multaNic, url.origin);
                if (falha)
                    throw falha;
                const resultado = await lerResultado(page, placa, ait, !multa);
                if (resultado)
                    return resultado;
                if (!multa || !multaNic)
                    throw mudou();
                const retorno = await page.goto(home, { waitUntil: 'domcontentloaded', timeout });
                if (!(retorno === null || retorno === void 0 ? void 0 : retorno.ok()))
                    throw indisponivel();
                await verificarControles(page, url.origin);
                const nic = await linkVisivel(page, 'multa nic');
                if (!nic)
                    throw mudou();
                await clicarNavegando(page, nic, url.origin);
                if (falha)
                    throw falha;
                const resultadoNic = await lerResultado(page, placa, ait, true);
                if (!resultadoNic)
                    throw mudou();
                return resultadoNic;
            }
            finally {
                await browser.close();
            }
        });
    }
}
exports.situacaoMultaUberlandia = new SituacaoMultaUberlandia();
