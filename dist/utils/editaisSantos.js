"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.editaisSantos = exports.descreverErroEditaisSantos = exports.fonteEditaisSantos = void 0;
const axios_1 = __importDefault(require("axios"));
const cheerio_1 = require("cheerio");
const periodoDiarioMG_1 = require("./periodoDiarioMG");
const respostaDebitosMG_1 = require("./respostaDebitosMG");
const serviceUrl = 'https://www.vtx2.com.br/infracoes/index.php';
const prazoTotal = 12000;
const maximoLinhas = 2000;
const maximoBytes = 2 * 1024 * 1024;
exports.fonteEditaisSantos = 'CET-SANTOS';
class FalhaEditaisSantos extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function invalida() {
    return new FalhaEditaisSantos('SANTOS_EDITAIS_INVALID_RESPONSE', 'Os editais da CET-Santos não apresentaram um resultado completo e reconhecido.');
}
function indisponivel() {
    return new FalhaEditaisSantos('SANTOS_EDITAIS_UNAVAILABLE', 'Não foi possível consultar os editais públicos da CET-Santos.');
}
function tempoEsgotado() {
    return new FalhaEditaisSantos('SANTOS_EDITAIS_TIMEOUT', 'Os editais da CET-Santos excederam o prazo da consulta.', 504);
}
function descreverErroEditaisSantos(erro) {
    const falha = erro instanceof FalhaEditaisSantos ? erro : indisponivel();
    return { status: falha.status, code: falha.code, message: falha.message };
}
exports.descreverErroEditaisSantos = descreverErroEditaisSantos;
function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
async function lerHTML(url, sinal, parametros) {
    try {
        const resposta = await axios_1.default.request({
            url: url.href, method: parametros ? 'POST' : 'GET', data: parametros === null || parametros === void 0 ? void 0 : parametros.toString(),
            headers: parametros ? { 'Content-Type': 'application/x-www-form-urlencoded' } : undefined,
            signal: sinal, timeout: prazoTotal, maxRedirects: 0, maxContentLength: maximoBytes,
            responseType: 'text', validateStatus: () => true,
        });
        if (resposta.status !== 200)
            throw indisponivel();
        if (typeof resposta.data !== 'string' || !/^text\/html\b/i.test(String(resposta.headers['content-type'] || '')))
            throw invalida();
        const $ = (0, cheerio_1.load)(resposta.data);
        // O layout compartilha script/campo oculto reCAPTCHA com outros serviços; o formulário de editais não pede esse token.
        if ($('input[type="password"],iframe[src*="captcha"],.g-recaptcha,.h-captcha').length)
            throw invalida();
        $('script,style').remove();
        if (/confirme que.{0,15}humano|verifique que.{0,15}humano/i.test(normalizar($('body').text())))
            throw invalida();
        return $;
    }
    catch (erro) {
        if (sinal.aborted || axios_1.default.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT'].includes(erro.code || ''))
            throw tempoEsgotado();
        throw erro instanceof FalhaEditaisSantos ? erro : indisponivel();
    }
}
function conferirFormulario($, base) {
    const campos = $('form input[name="p"][value="pesqMultasExibir"]');
    const formulario = campos.closest('form');
    if (campos.length !== 1 || formulario.find('input[name="nTextoPesq"]').length !== 1 ||
        normalizar(formulario.attr('method') || '') !== 'post' ||
        new URL(formulario.attr('action') || '', base).href !== base.href)
        throw invalida();
    const periodo = /publicacoes de (\d{2}\/\d{2}\/\d{4}) a (\d{2}\/\d{2}\/\d{4})/.exec(normalizar($('body').text()));
    const inicio = periodo && (0, respostaDebitosMG_1.dataInformada)(periodo[1]);
    const fim = periodo && (0, respostaDebitosMG_1.dataInformada)(periodo[2]);
    if (!inicio || !fim || inicio > fim)
        throw invalida();
    return { inicio, fim };
}
function conferirPaginacao($) {
    // A consulta observada entrega uma tabela integral. Paginação futura precisa ser implementada antes de aceitar um subconjunto.
    if ($('.pagination,.paginacao,[rel="next"]').length || $('a[href],a[onclick],button').toArray().some(el => /^(?:proxima(?: pagina)?|seguinte|next(?: page)?|\d+)$/.test(normalizar($(el).text())) ||
        /[?&](?:pagina|page)=\d+/i.test($(el).attr('href') || '')))
        throw invalida();
}
function lerOcorrencias($, base, placa, cobertura, periodo) {
    conferirPaginacao($);
    const vazio = $('h1').toArray().some(el => normalizar($(el).text()) === 'placa nao encontrada');
    if (vazio) {
        if ($('table').length)
            throw invalida();
        return [];
    }
    if (!normalizar($('body').text()).includes('resultado da pesquisa'))
        throw invalida();
    const cabecalho = 'placa|ait|data da infracao|enquadramento|data de publicacao|tipo de notificacao|edital';
    const tabelas = $('table').filter((_, tabela) => $(tabela).find('tr').first().children('td,th')
        .toArray().map(celula => normalizar($(celula).text())).join('|') === cabecalho);
    if (tabelas.length !== 1)
        throw invalida();
    const linhas = tabelas.find('tr').slice(1);
    if (!linhas.length || linhas.length > maximoLinhas)
        throw invalida();
    const autos = new Map();
    for (const linha of linhas.toArray()) {
        const celulas = $(linha).children('td');
        const [placaExibida, ait, data, enquadramento, publicacao, tipo] = celulas.toArray().map(el => $(el).text().trim());
        const dataInfracao = (0, respostaDebitosMG_1.dataInformada)(data);
        const dataPublicacao = (0, respostaDebitosMG_1.dataInformada)(publicacao);
        const href = celulas.eq(6).find('a[href]').attr('href');
        if (celulas.length !== 7 || placaExibida.toUpperCase().replace('-', '') !== placa || !/^[A-Z\d]{4,20}$/.test(ait) ||
            !/^\d{5}$/.test(enquadramento) || !/^(autuacao|penalidade)$/.test(normalizar(tipo)) ||
            !dataInfracao || !dataPublicacao || dataInfracao > dataPublicacao ||
            dataPublicacao < cobertura.inicio || dataPublicacao > cobertura.fim || !href || celulas.eq(6).find('a[href]').length !== 1)
            throw invalida();
        const edital = new URL(href, base);
        if (edital.origin !== base.origin || edital.username || edital.password || edital.search || edital.hash ||
            !/^\/infracoes_arquivos\/pdf\/\d{8}[AP]\.pdf$/.test(edital.pathname))
            throw invalida();
        if (dataPublicacao < periodo.inicio || dataPublicacao > periodo.fim)
            continue;
        const ocorrencia = {
            dataHoraMulta: dataInfracao, dataVencimento: null, descricao: `Enquadramento: ${enquadramento}`,
            fonte: exports.fonteEditaisSantos, identificador: ait, linhaDigitavel: null, local: null, uf: null, valor: null,
        };
        const anterior = autos.get(ait);
        if (anterior && (anterior.dataHoraMulta !== ocorrencia.dataHoraMulta || anterior.descricao !== ocorrencia.descricao))
            throw invalida();
        autos.set(ait, ocorrencia);
    }
    return [...autos.values()];
}
class EditaisSantos {
    async consultar(entrada, dataInicial, dataFinal) {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) ||
            !(0, periodoDiarioMG_1.dataValida)(dataInicial) || !(0, periodoDiarioMG_1.dataValida)(dataFinal) || dataInicial > dataFinal)
            throw invalida();
        const placa = entrada.trim().toUpperCase().replace('-', '');
        const base = new URL(process.env.SANTOS_EDITAIS_URL || serviceUrl);
        const local = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) && base.protocol === 'http:';
        if ((!local && base.origin !== new URL(serviceUrl).origin) || base.pathname !== '/infracoes/index.php' ||
            base.username || base.password || base.search || base.hash)
            throw invalida();
        const formulario = new URL(base.href);
        formulario.searchParams.set('p', 'pesqMultas');
        const sinal = AbortSignal.timeout(prazoTotal);
        const cobertura = conferirFormulario(await lerHTML(formulario, sinal), base);
        if (dataFinal < cobertura.inicio || dataInicial > cobertura.fim)
            return [];
        const parametros = new URLSearchParams({ p: 'pesqMultasExibir', nTextoPesq: placa, submit: 'Pesquisar >>' });
        return lerOcorrencias(await lerHTML(base, sinal, parametros), base, placa, cobertura, { inicio: dataInicial, fim: dataFinal });
    }
}
exports.editaisSantos = new EditaisSantos();
