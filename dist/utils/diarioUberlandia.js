"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.diarioUberlandia = exports.descreverErroDiarioUberlandia = exports.fonteSettranUberlandia = void 0;
const axios_1 = __importDefault(require("axios"));
const cheerio_1 = require("cheerio");
const respostaDebitosMG_1 = require("./respostaDebitosMG");
const origemOficial = 'https://diario.uberlandia.mg.gov.br';
const paginasPorGrafia = 12;
const maximoEditais = 60;
const prazoTotal = 45000;
const campoBusca = 'BuscaSearch[q]';
exports.fonteSettranUberlandia = 'SETTRAN-Uberlândia';
class FalhaDiario extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function mudou() {
    return new FalhaDiario('UBERLANDIA_DIARIO_CHANGED', 'O Diário de Uberlândia apresentou uma busca ou um edital em formato diferente do esperado.');
}
function excedeuLimite() {
    return new FalhaDiario('UBERLANDIA_DIARIO_LIMIT', 'A busca no Diário de Uberlândia excedeu o limite de páginas ou editais por consulta.');
}
function indisponivel() {
    return new FalhaDiario('UBERLANDIA_DIARIO_UNAVAILABLE', 'Não foi possível concluir a consulta pública ao Diário de Uberlândia.');
}
function descreverErroDiarioUberlandia(error) {
    const falha = error instanceof FalhaDiario ? error : indisponivel();
    return { status: falha.status, code: falha.code, message: falha.message };
}
exports.descreverErroDiarioUberlandia = descreverErroDiarioUberlandia;
function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
function editalDeInfracao(titulo) {
    return /^edital de notificacao de (autuacao|penalidade) por infracao de transito\b/.test(normalizar(titulo));
}
function buscaPublica(origem, termo) {
    const url = new URL('/busca', origem);
    for (const [campo, valor] of Object.entries({
        q: termo, data_ano: '', id_diario: '', data_inicio: '', data_fim: '', sort: 'relevancia', modulo: 'all',
    }))
        url.searchParams.set(`BuscaSearch[${campo}]`, valor);
    return url;
}
async function lerHTML(url, limite) {
    const restante = limite - Date.now();
    const timeout = () => new FalhaDiario('UBERLANDIA_DIARIO_TIMEOUT', 'O Diário de Uberlândia excedeu o tempo da consulta.', 504);
    if (restante <= 0)
        throw timeout();
    const sinal = AbortSignal.timeout(Math.min(12000, restante));
    try {
        const resposta = await axios_1.default.get(url.href, {
            signal: sinal, maxRedirects: 0, responseType: 'text', validateStatus: () => true,
        });
        if (resposta.status !== 200)
            throw indisponivel();
        if (!/^text\/html\b/i.test(String(resposta.headers['content-type'] || '')))
            throw mudou();
        const $ = (0, cheerio_1.load)(resposta.data);
        if ($('iframe[src*="captcha"],.g-recaptcha,.h-captcha').length) {
            throw new FalhaDiario('UBERLANDIA_DIARIO_CAPTCHA_REQUIRED', 'O Diário de Uberlândia exige verificação humana.', 503);
        }
        if ($('input[type="password"]').length) {
            throw new FalhaDiario('UBERLANDIA_DIARIO_LOGIN_REQUIRED', 'O Diário de Uberlândia exige autenticação.', 503);
        }
        return $;
    }
    catch (error) {
        if (sinal.aborted)
            throw timeout();
        throw error instanceof FalhaDiario ? error : indisponivel();
    }
}
function linkDaPagina(href, atual, termo) {
    if (!href)
        throw mudou();
    const link = new URL(href, atual);
    if (link.origin !== atual.origin || link.username || link.password || link.pathname !== '/busca' ||
        link.searchParams.get(campoBusca) !== termo || !/^\d+$/.test(link.searchParams.get('page') || ''))
        throw mudou();
    return link;
}
async function coletarEditais(origem, termo, limite, editais) {
    let url = buscaPublica(origem, termo);
    let ultima;
    const assinaturas = new Set();
    for (let numero = 1; numero <= paginasPorGrafia; numero++) {
        const $ = await lerHTML(url, limite);
        if ($('form[action="/busca"] input[name="BuscaSearch[q]"]').val() !== termo)
            throw mudou();
        const cards = $('.publicacao .box-publicacao h4 a');
        const ajuda = $('.box-solicitacao strong').toArray().some(el => normalizar($(el).text()) === 'como funciona a busca');
        if (!cards.length) {
            if (numero === 1 && ajuda && !$('.publicacao .box-publicacao, .pagination').length)
                return;
            throw mudou();
        }
        if (ajuda)
            throw mudou();
        const links = cards.toArray().map(el => {
            const href = $(el).attr('href');
            if (!href)
                throw mudou();
            const link = new URL(href, origem);
            if (editalDeInfracao($(el).text())) {
                if (link.origin !== origem.origin || link.username || link.password ||
                    !/^\/documento\/view\/\d+$/.test(link.pathname) || link.search || link.hash)
                    throw mudou();
                editais.add(link.href);
                if (editais.size > maximoEditais)
                    throw excedeuLimite();
            }
            return link.href;
        });
        const assinatura = JSON.stringify(links.sort());
        if (assinaturas.has(assinatura))
            throw mudou();
        assinaturas.add(assinatura);
        const paginacao = $('ul.pagination');
        if (!paginacao.length && numero === 1)
            return;
        if (paginacao.length !== 1 || paginacao.find('li.active').text().trim() !== String(numero))
            throw mudou();
        const seguinte = paginacao.find('li.next');
        const final = paginacao.find('li.last');
        if (seguinte.length !== 1 || final.length !== 1)
            throw mudou();
        if (seguinte.hasClass('disabled')) {
            if (!final.hasClass('disabled') || (ultima !== undefined && ultima !== numero))
                throw mudou();
            return;
        }
        const proxima = linkDaPagina(seguinte.find('a').attr('href'), url, termo);
        const ultimaAtual = Number(linkDaPagina(final.find('a').attr('href'), url, termo).searchParams.get('page'));
        if (ultimaAtual > paginasPorGrafia)
            throw excedeuLimite();
        if (Number(proxima.searchParams.get('page')) !== numero + 1 || ultimaAtual <= numero ||
            (ultima !== undefined && ultima !== ultimaAtual))
            throw mudou();
        ultima = ultimaAtual;
        url = proxima;
    }
    throw excedeuLimite();
}
function valorDaMulta(texto) {
    const quantia = texto.replace(/^R\$\s*/, '');
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/.test(quantia))
        throw mudou();
    return Number(quantia.replace(/\./g, '').replace(',', '.'));
}
async function lerEdital(url, placa, limite, autos) {
    var _a, _b, _c, _d;
    const $ = await lerHTML(url, limite);
    const titulo = $('h2').toArray().map(el => $(el).text()).find(editalDeInfracao);
    if (!titulo || !/secretaria municipal (?:de )?transito e transportes de uberlandia\s*[-–—]\s*settran/.test(normalizar($('body').text())))
        throw mudou();
    const penalidade = normalizar(titulo).includes('penalidade');
    const tabelas = $('table').toArray().map(tabela => {
        const linhas = $(tabela).find('tr').toArray().map(linha => $(linha).children('th,td').toArray().map(celula => $(celula).text().replace(/\s+/g, ' ').trim()));
        const cabecalho = (linhas.shift() || []).map(c => normalizar(c).replace(/[. /]+/g, ' ').trim());
        return { cabecalho, linhas };
    });
    const descricao = new Map();
    for (const { cabecalho, linhas } of tabelas) {
        const cod = cabecalho.indexOf('infr desdobr'), desc = cabecalho.indexOf('descricao da infracao');
        if (cod >= 0 && desc >= 0) {
            for (const linha of linhas)
                if (linha[cod] && linha[desc])
                    descricao.set(linha[cod], linha[desc]);
        }
    }
    const tabelasDeAutos = tabelas.filter(t => t.cabecalho.includes('placa'));
    if (!tabelasDeAutos.length)
        throw mudou();
    for (const { cabecalho, linhas } of tabelasDeAutos) {
        const [p, ait, data, codigo, valor] = ['placa', 'nro ait', 'data', 'cod infr desdobr', 'valor'].map(c => cabecalho.indexOf(c));
        if (Math.min(p, ait, data, codigo) < 0 || (penalidade && valor < 0) || !linhas.length)
            throw mudou();
        for (const linha of linhas) {
            if (!/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(linha[p] || '') || linha[p].toUpperCase().replace('-', '') !== placa)
                continue;
            const identificador = (_a = linha[ait]) === null || _a === void 0 ? void 0 : _a.toUpperCase(), dataHoraMulta = (0, respostaDebitosMG_1.dataInformada)(linha[data]);
            if (!/^[A-Z0-9]{6,16}$/.test(identificador || '') || !dataHoraMulta || !/^\d{3}-\d{2}$/.test(linha[codigo]))
                throw mudou();
            const quantia = valor < 0 ? null : valorDaMulta(linha[valor] || '');
            const anterior = autos.get(identificador);
            if (anterior && (anterior.dataHoraMulta !== dataHoraMulta || (anterior.valor !== null && quantia !== null && anterior.valor !== quantia)))
                throw mudou();
            autos.set(identificador, {
                fonte: exports.fonteSettranUberlandia, identificador, dataHoraMulta, valor: (_b = quantia !== null && quantia !== void 0 ? quantia : anterior === null || anterior === void 0 ? void 0 : anterior.valor) !== null && _b !== void 0 ? _b : null,
                descricao: (_d = (_c = descricao.get(linha[codigo])) !== null && _c !== void 0 ? _c : anterior === null || anterior === void 0 ? void 0 : anterior.descricao) !== null && _d !== void 0 ? _d : ('Código ' + linha[codigo]),
                uf: 'MG', dataVencimento: null, linhaDigitavel: null, local: null,
            });
        }
    }
}
exports.diarioUberlandia = {
    async consultar(entrada) {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()))
            throw mudou();
        const placa = entrada.trim().toUpperCase().replace('-', '');
        const origem = new URL(process.env.MG_UBERLANDIA_DIARIO_URL || origemOficial);
        const limite = Date.now() + prazoTotal;
        const editais = new Set();
        for (const termo of [placa, placa.slice(0, 3) + '-' + placa.slice(3)])
            await coletarEditais(origem, termo, limite, editais);
        const autos = new Map();
        for (const href of editais)
            await lerEdital(new URL(href), placa, limite, autos);
        return [...autos.values()];
    },
};
