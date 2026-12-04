"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.diarioMunicipalAMM = exports.descreverErroDiarioMunicipalAMM = void 0;
const axios_1 = __importDefault(require("axios"));
const cheerio_1 = require("cheerio");
const periodoDiarioMG_1 = require("./periodoDiarioMG");
const respostaDebitosMG_1 = require("./respostaDebitosMG");
const serviceUrl = 'https://www.diariomunicipal.com.br/amm-mg/';
const timeout = 12000;
// O orçamento evita transformar uma consulta de placa em coleta de todo o acervo.
const maximoMaterias = 40;
const maximoPaginas = 10;
const requisicoesSimultaneas = 2;
let emAndamento = 0;
const aguardando = [];
class PortalError extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function changed() {
    return new PortalError('AMM_MG_CHANGED', 'O diário da AMM-MG não apresentou um resultado completo e reconhecido.');
}
function unavailable() {
    return new PortalError('AMM_MG_UNAVAILABLE', 'Não foi possível concluir a consulta pública ao diário da AMM-MG.');
}
function exceeded() {
    return new PortalError('AMM_MG_LIMIT_REACHED', 'A consulta ultrapassou o limite de 40 matérias ou 10 páginas por grafia. Restrinja o período.');
}
function descreverErroDiarioMunicipalAMM(error) {
    const failure = error instanceof PortalError ? error :
        axios_1.default.isAxiosError(error) && ['ECONNABORTED', 'ETIMEDOUT'].includes(error.code || '')
            ? new PortalError('AMM_MG_TIMEOUT', 'O diário da AMM-MG não respondeu no tempo esperado.', 504)
            : unavailable();
    return { status: failure.status, code: failure.code, message: failure.message };
}
exports.descreverErroDiarioMunicipalAMM = descreverErroDiarioMunicipalAMM;
function normalized(value) {
    return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase();
}
async function readHtml(url) {
    if (emAndamento >= requisicoesSimultaneas)
        await new Promise(resolve => aguardando.push(resolve));
    else
        emAndamento++;
    try {
        const response = await axios_1.default.get(url.href, { timeout, maxRedirects: 0, responseType: 'text', validateStatus: () => true });
        if (typeof response.data !== 'string')
            throw changed();
        const $ = (0, cheerio_1.load)(response.data);
        if ($('.g-recaptcha,iframe[src*="captcha"],input[name*="captcha"]').length) {
            throw new PortalError('AMM_MG_CAPTCHA_REQUIRED', 'O diário da AMM-MG exige resolução manual de captcha.', 503);
        }
        if ($('input[type="password"]').length)
            throw new PortalError('AMM_MG_LOGIN_REQUIRED', 'O diário da AMM-MG exige autenticação.', 503);
        if (response.status !== 200)
            throw unavailable();
        $('script,style').remove();
        return $;
    }
    finally {
        const next = aguardando.shift();
        if (next)
            next();
        else
            emAndamento--;
    }
}
function searchUrl(base, grafia, dataInicial, dataFinal) {
    const url = new URL('pesquisar', base);
    const filtros = { texto: `"${grafia}"`, titulo: '', entidade: '', orgao: '', dataInicio: dataInicial, dataFim: dataFinal, ordenacao: 'recente', pagina: '1' };
    for (const [key, value] of Object.entries(filtros))
        url.searchParams.set(`busca_avancada[${key}]`, value);
    return url;
}
function assertSearchUrl(url, expected, page) {
    if (url.origin !== expected.origin || url.pathname !== expected.pathname || url.searchParams.get('busca_avancada[pagina]') !== String(page))
        throw changed();
    for (const key of ['texto', 'dataInicio', 'dataFim']) {
        if (url.searchParams.get(`busca_avancada[${key}]`) !== expected.searchParams.get(`busca_avancada[${key}]`))
            throw changed();
    }
    if (url.searchParams.get('busca_avancada[entidade]') || url.searchParams.get('busca_avancada[orgao]'))
        throw changed();
}
async function search(base, grafia, dataInicial, dataFinal, referencias) {
    const expected = searchUrl(base, grafia, dataInicial, dataFinal);
    let current = expected;
    let page = 1;
    let total;
    const seen = new Set();
    while (current) {
        if (page > maximoPaginas)
            throw exceeded();
        assertSearchUrl(current, expected, page);
        const $ = await readHtml(current);
        for (const key of ['texto', 'dataInicio', 'dataFim']) {
            if ($(`input[name="busca_avancada[${key}]"]`).val() !== expected.searchParams.get(`busca_avancada[${key}]`))
                throw changed();
        }
        const cards = $('.materia-card');
        const empty = $('p').toArray().some(p => normalized($(p).text()).startsWith('nenhuma materia encontrada com esses filtros.'));
        if (Boolean(cards.length) === empty)
            throw changed();
        const identities = [];
        cards.each((_, card) => {
            const href = $(card).find('.materia-card__titulo a').attr('href');
            if (!href)
                throw changed();
            const url = new URL(href, base);
            if (url.origin !== base.origin || !url.pathname.startsWith(`${base.pathname}materia/`) || !/\/materia\/[A-F\d]{8}$/.test(url.pathname))
                throw changed();
            const dateText = $(card).find('dt').toArray().find(dt => normalized($(dt).text()) === 'circulacao');
            const data = (0, respostaDebitosMG_1.dataInformada)(dateText ? $(dateText).next('dd').text().trim() : null);
            if (!data || data < dataInicial || data > dataFinal)
                throw changed();
            identities.push(url.href);
            referencias.set(url.href, { url, data });
            if (referencias.size > maximoMaterias)
                throw exceeded();
        });
        const signature = identities.slice().sort().join('|');
        if (seen.has(signature))
            throw changed();
        seen.add(signature);
        const pagination = /Pagina\s+(\d+)\s+de\s+(\d+)/i.exec(normalized($('body').text()));
        const nextLinks = $('a').toArray().filter(a => /^proxima\b/.test(normalized($(a).text())));
        if (nextLinks.length > 1)
            throw changed();
        const pages = pagination ? Number(pagination[2]) : 1;
        if (pages > maximoPaginas)
            throw exceeded();
        if ((pagination && Number(pagination[1]) !== page) || pages < page || (total !== undefined && total !== pages))
            throw changed();
        if (Boolean(nextLinks.length) !== (page < pages) || (empty && (page !== 1 || pages !== 1)))
            throw changed();
        total = pages;
        const nextHref = nextLinks.length ? $(nextLinks[0]).attr('href') : undefined;
        if (nextLinks.length && !nextHref)
            throw changed();
        current = nextHref ? new URL(nextHref, current) : undefined;
        page++;
    }
}
function parseAmount(value) {
    if (!value)
        return null;
    if (!/^(?:R\$\s*)?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/.test(value))
        throw changed();
    const number = Number(value.replace(/^R\$\s*/, '').replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(number))
        throw changed();
    return number;
}
function isAitHeader(label) {
    return /^(?:nro |n[º°.]? |numero (?:do )?)?ait$/.test(label);
}
function continuationRow(headers, cells) {
    if (cells.length !== headers.length || ![4, 5].includes(headers.length))
        return false;
    const kinds = headers.map(label => label === 'placa' ? 'placa' : isAitHeader(label) ? 'ait' :
        /^data (?:da )?infracao$/.test(label) ? 'data' : /^codigo (?:da )?infracao$/.test(label) ? 'codigo' :
            /^valor (?:da )?multa$/.test(label) ? 'valor' : '');
    if (new Set(kinds).size !== kinds.length || !['placa', 'ait', 'data', 'codigo'].every(kind => kinds.includes(kind)))
        return false;
    return cells.every((cell, index) => {
        switch (kinds[index]) {
            case 'placa': return /^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(cell);
            case 'ait': return /^[A-Z\d][A-Z\d./-]{3,39}$/i.test(cell);
            case 'data': return (0, respostaDebitosMG_1.dataInformada)(cell) !== null;
            case 'codigo': return /^\d{4}[-/]\d$/.test(cell);
            case 'valor': return !cell || /^(?:R\$\s*)?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/.test(cell);
            default: return false;
        }
    });
}
async function readOccurrences(referencia, placa) {
    const $ = await readHtml(referencia.url);
    const article = $('article.documento');
    if (article.length !== 1)
        throw changed();
    const titulo = normalized(article.find('h5').text());
    const intro = normalized(article.text().split(article.find('table').first().text())[0]);
    const explicitHeader = article.find('tr').toArray().some(row => {
        const labels = $(row).children('td,th').toArray().map(cell => normalized($(cell).text()));
        return labels.includes('placa') && labels.some(isAitHeader) &&
            labels.some(label => /^data (?:da )?infracao$/.test(label)) && labels.some(label => /^codigo (?:da )?infracao$/.test(label));
    });
    const shortTitle = /edital\s+(?:nai|nip)\b/.test(titulo) &&
        /departamento municipal de (?:transito|transportes?.{0,30}transito)/.test(intro) && explicitHeader;
    if (!/infrac(?:ao|oes).{0,60}(?:transito|nao identificacao do condutor)/.test(titulo) && !shortTitle)
        return [];
    const entidade = article.find('h1.documento__entidade').text().trim();
    if (!/^(prefeitura|municipio)\b/.test(normalized(entidade)))
        throw changed();
    // A entidade publicadora pode publicar edital de outro autuador; nesse caso não atribuímos o auto à prefeitura.
    if (/\b(?:detran|der[\s/-]|dnit|prf|policia rodoviaria|policia militar)\b/.test(`${titulo} ${intro}`))
        throw changed();
    const ocorrencias = [];
    let reconhecida = false;
    const tables = article.find('table').toArray();
    let previousTable;
    let previousHeaders;
    for (const table of tables) {
        const rows = $(table).find('tr').toArray();
        const headerIndex = rows.findIndex(row => {
            const labels = $(row).children('td,th').toArray().map(cell => normalized($(cell).text()));
            return labels.includes('placa') && labels.some(isAitHeader);
        });
        let headers = headerIndex >= 0 ? $(rows[headerIndex]).children('td,th').toArray().map(cell => normalized($(cell).text())) : undefined;
        if (headerIndex < 0) {
            let adjacent = previousTable !== undefined && table.parent === previousTable.parent && $(table).attr('class') === $(previousTable).attr('class');
            let sibling = table.prev;
            while (adjacent && sibling && sibling !== previousTable) {
                if (sibling.type === 'text')
                    adjacent = normalized(sibling.data) === '';
                else if (sibling.type !== 'comment')
                    adjacent = sibling.type === 'tag' &&
                        ['p', 'br'].includes(sibling.tagName) && normalized($(sibling).text()) === '' &&
                        $(sibling).find('table,h1,h2,h3,h4,h5,h6').length === 0;
                sibling = sibling.prev;
            }
            const dataRows = rows.filter(row => $(row).text().trim());
            const compatible = previousHeaders && dataRows.length > 0 && dataRows.every(row => {
                const cells = $(row).children('td,th');
                return cells.toArray().every(cell => !$(cell).attr('rowspan') || $(cell).attr('rowspan') === '1') &&
                    continuationRow(previousHeaders, cells.toArray().map(cell => $(cell).text().trim()));
            });
            // Exportações Word dividem a mesma tabela em blocos; só propagamos o esquema através de separadores vazios e linhas compatíveis.
            if (adjacent && sibling === previousTable && compatible)
                headers = previousHeaders;
        }
        previousTable = table;
        previousHeaders = headers;
        if (!headers) {
            const matches = $(table).find('td,th').toArray().some(cell => $(cell).text().trim().toUpperCase().replace('-', '') === placa);
            if (matches)
                throw changed();
            continue;
        }
        reconhecida = true;
        const plateIndex = headers.indexOf('placa');
        const aitIndex = headers.findIndex(isAitHeader);
        const dateIndex = headers.findIndex(label => /^data (?:da )?infracao$/.test(label));
        const codeIndex = headers.findIndex(label => /^codigo (?:da )?infracao$/.test(label));
        const valueIndex = headers.findIndex(label => /^valor (?:da )?multa$/.test(label));
        for (const row of rows.slice(headerIndex + 1)) {
            const cells = $(row).children('td,th').toArray().map(cell => $(cell).text().trim());
            if ((cells[plateIndex] || '').toUpperCase().replace('-', '') !== placa)
                continue;
            if (cells.length !== headers.length || !/^[A-Z\d][A-Z\d./-]{3,39}$/i.test(cells[aitIndex] || ''))
                throw changed();
            const data = dateIndex < 0 || !cells[dateIndex] ? null : (0, respostaDebitosMG_1.dataInformada)(cells[dateIndex]);
            if (dateIndex >= 0 && cells[dateIndex] && !data)
                throw changed();
            ocorrencias.push({
                dataHoraMulta: data, dataVencimento: null,
                descricao: codeIndex >= 0 && cells[codeIndex] ? `Código da infração: ${cells[codeIndex]}` : null,
                fonte: `${entidade} (AMM-MG)`, identificador: cells[aitIndex],
                linhaDigitavel: null, local: null, uf: null,
                valor: valueIndex < 0 ? null : parseAmount(cells[valueIndex]),
            });
        }
    }
    const pattern = new RegExp(`(?:^|[^A-Z0-9])${placa.slice(0, 3)}-?${placa.slice(3)}(?:[^A-Z0-9]|$)`, 'i');
    const plateCell = article.find('td,th').toArray().some(cell => $(cell).text().trim().toUpperCase().replace('-', '') === placa);
    if (!reconhecida && (plateCell || pattern.test(article.text())))
        throw changed();
    return ocorrencias;
}
function merge(ocorrencias) {
    var _a, _b, _c;
    const unique = new Map();
    for (const occurrence of ocorrencias) {
        const key = normalized(`${occurrence.fonte}|${occurrence.identificador}`);
        const previous = unique.get(key);
        if (!previous) {
            unique.set(key, occurrence);
            continue;
        }
        for (const field of ['dataHoraMulta', 'descricao', 'valor']) {
            if (previous[field] !== null && occurrence[field] !== null && previous[field] !== occurrence[field])
                throw changed();
        }
        unique.set(key, { ...previous, dataHoraMulta: (_a = previous.dataHoraMulta) !== null && _a !== void 0 ? _a : occurrence.dataHoraMulta, descricao: (_b = previous.descricao) !== null && _b !== void 0 ? _b : occurrence.descricao, valor: (_c = previous.valor) !== null && _c !== void 0 ? _c : occurrence.valor });
    }
    return [...unique.values()];
}
class DiarioMunicipalAMM {
    async consultar(entrada, dataInicial, dataFinal) {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) || !(0, periodoDiarioMG_1.dataValida)(dataInicial) || !(0, periodoDiarioMG_1.dataValida)(dataFinal) || dataInicial > dataFinal)
            throw changed();
        const placa = entrada.trim().toUpperCase().replace('-', '');
        const base = new URL(process.env.MG_AMM_URL || serviceUrl);
        if (!['http:', 'https:'].includes(base.protocol))
            throw changed();
        if (!base.pathname.endsWith('/'))
            base.pathname += '/';
        const referencias = new Map();
        for (const grafia of [placa, `${placa.slice(0, 3)}-${placa.slice(3)}`])
            await search(base, grafia, dataInicial, dataFinal, referencias);
        const ocorrencias = [];
        const documents = [...referencias.values()];
        for (let i = 0; i < documents.length; i += requisicoesSimultaneas) {
            const results = await Promise.all(documents.slice(i, i + requisicoesSimultaneas).map(document => readOccurrences(document, placa)));
            results.forEach(result => ocorrencias.push(...result));
        }
        return merge(ocorrencias);
    }
}
exports.diarioMunicipalAMM = new DiarioMunicipalAMM();
