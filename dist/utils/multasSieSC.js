"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.multasSieSC = exports.descreverErroMultasSieSC = exports.fonteMultasSieSC = void 0;
const axios_1 = __importDefault(require("axios"));
const cheerio_1 = require("cheerio");
const respostaDebitosMG_1 = require("./respostaDebitosMG");
exports.fonteMultasSieSC = 'SIE-SC';
const enderecoOficial = 'https://www.sie.sc.gov.br/gem/consultaAutos.do?method=consulta';
const prazoTotal = 20000;
const maximoBytes = 2 * 1024 * 1024;
class FalhaSieSC extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function falha(tipo) {
    const mensagens = {
        INVALID_INPUT: 'Informe placa válida e Renavam com 11 dígitos em formato de texto.',
        INVALID_RESPONSE: 'A SIE-SC não apresentou autos completos e reconhecidos para o veículo.',
        UNAVAILABLE: 'Não foi possível consultar os autos públicos da SIE-SC.',
        TIMEOUT: 'A consulta de autos da SIE-SC excedeu o prazo.',
        CAPTCHA_REQUIRED: 'A SIE-SC exigiu um desafio humano para esta consulta.',
        AUTH_REQUIRED: 'A SIE-SC exigiu autenticação ou redirecionamento adicional para esta consulta.',
    };
    return new FalhaSieSC(`SIE_SC_${tipo}`, mensagens[tipo], tipo === 'INVALID_INPUT' ? 400 : tipo === 'TIMEOUT' ? 504 : 502);
}
function descreverErroMultasSieSC(erro) {
    const descricao = erro instanceof FalhaSieSC ? erro : falha('UNAVAILABLE');
    return { status: descricao.status, code: descricao.code, message: descricao.message };
}
exports.descreverErroMultasSieSC = descreverErroMultasSieSC;
function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
function texto(valor, limite) {
    const limpo = valor.replace(/\s+/g, ' ').trim();
    if (!limpo || limpo.length > limite || /[\u0000-\u001f]/.test(limpo))
        throw falha('INVALID_RESPONSE');
    return limpo;
}
function conferirDestino(entrada, base, sessao = false) {
    let url;
    try {
        url = new URL(entrada, base);
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    const caminho = sessao ? /^\/gem\/consultaAutos\.do(?:;jsessionid=[a-z\d._-]{1,200})?$/i : /^\/gem\/consultaAutos\.do$/;
    if (url.origin !== base.origin || !caminho.test(url.pathname) || url.search !== '?method=consulta' ||
        url.username || url.password || url.hash)
        throw falha('INVALID_RESPONSE');
    return url;
}
function origemConsulta() {
    let base;
    try {
        base = new URL(process.env.SIE_SC_URL || enderecoOficial);
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    const local = base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
    if (!local && base.origin !== new URL(enderecoOficial).origin)
        throw falha('INVALID_RESPONSE');
    return conferirDestino(base.href, base);
}
function pagina(html) {
    const $ = (0, cheerio_1.load)(html);
    const scriptCaptcha = $('script').toArray().some(el => /\b(?:grecaptcha|hcaptcha|turnstile)\b/i.test($(el).text()));
    if (scriptCaptcha || $('.h-captcha,.g-recaptcha,.cf-turnstile,#challenge-form,input[name*="captcha" i],img[src*="captcha" i],iframe[src*="captcha" i],script[src*="captcha" i],script[src*="turnstile" i]').length)
        throw falha('CAPTCHA_REQUIRED');
    if ($('input[type="password"],form[action*="acesso.gov.br"]').length)
        throw falha('AUTH_REQUIRED');
    $('script,style').remove();
    const conteudo = normalizar($('body').text());
    if (/verificacao de seguranca|confirme que.{0,15}humano|verifique que.{0,15}humano|resolva.{0,20}captcha/.test(conteudo))
        throw falha('CAPTCHA_REQUIRED');
    if (/(?:entrar|login|autenticar).{0,40}gov\.br/.test(conteudo))
        throw falha('AUTH_REQUIRED');
    return $;
}
function criarSessao(base, sinal) {
    const cookies = new Map();
    return async (url, parametros) => {
        conferirDestino(url.href, base, Boolean(parametros));
        try {
            const resposta = await axios_1.default.request({
                url: url.href, method: parametros ? 'POST' : 'GET', data: parametros === null || parametros === void 0 ? void 0 : parametros.toString(),
                headers: {
                    ...(cookies.size ? { Cookie: [...cookies].map(([nome, valor]) => `${nome}=${valor}`).join('; ') } : {}),
                    ...(parametros ? { 'Content-Type': 'application/x-www-form-urlencoded', Referer: base.href } : {}),
                },
                signal: sinal, timeout: prazoTotal, maxRedirects: 0, maxContentLength: maximoBytes,
                responseType: 'arraybuffer', validateStatus: () => true,
            });
            for (const cookie of resposta.headers['set-cookie'] || []) {
                const par = /^([^=;\s]+)=([^;]*)/.exec(cookie);
                if (par && par[0].length <= 4096)
                    cookies.set(par[1], par[2]);
            }
            if (resposta.status === 401 || resposta.status >= 300 && resposta.status < 400)
                throw falha('AUTH_REQUIRED');
            const tipo = String(resposta.headers['content-type'] || '');
            if (!/^text\/html\b/i.test(tipo))
                throw falha('INVALID_RESPONSE');
            const $ = pagina(Buffer.from(resposta.data).toString(/8859-1|latin1/i.test(tipo) ? 'latin1' : 'utf8'));
            if (resposta.status !== 200)
                throw falha('UNAVAILABLE');
            return $;
        }
        catch (erro) {
            if (sinal.aborted || axios_1.default.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(erro.code || ''))
                throw falha('TIMEOUT');
            throw erro instanceof FalhaSieSC ? erro : falha('UNAVAILABLE');
        }
    };
}
function prepararConsulta($, base) {
    const form = $('form#main[name="gemautoForm"]');
    if (form.length !== 1 || normalizar(form.attr('method') || '') !== 'post' ||
        ['entity.cdPlaca', 'nuRenavam', 'nuAuto'].some(nome => form.find(`input[name="${nome}"]`).length !== 1))
        throw falha('INVALID_RESPONSE');
    const action = form.attr('action');
    if (!action)
        throw falha('INVALID_RESPONSE');
    return conferirDestino(action, base, true);
}
function lerResultado($, placa) {
    const zona = $('[id="aazone.autoList"]');
    const identidade = zona.find('table.tabela');
    const placaResultado = identidade.find('span.placa');
    const titulos = zona.find('span.Titulo');
    const tabelas = zona.find('table.multas');
    // O alerta de nenhum registro não identifica o veículo; esse formato não comprova ausência de autos.
    if (zona.length !== 1 || zona.find('#Titulo').length !== 1 || normalizar(zona.find('#Titulo').text()) !== 'resultado da consulta' ||
        identidade.length !== 1 || placaResultado.length !== 1 ||
        texto(placaResultado.text(), 8).replace('-', '').toUpperCase() !== placa ||
        normalizar(placaResultado.closest('tr').children('th').text()) !== 'placa' ||
        normalizar(titulos.first().text()) !== 'informacoes do veiculo' ||
        !tabelas.length || tabelas.length > 1000 || titulos.length !== tabelas.length + 1)
        throw falha('INVALID_RESPONSE');
    const autos = new Map();
    for (const titulo of titulos.slice(1).toArray()) {
        const numero = /^Auto de Infração N\. ([A-Z\d]{4,20})$/.exec(texto($(titulo).text(), 80));
        const tabela = $(titulo).next('table.multas');
        const interna = tabela.find('table.Interna');
        if (!numero || tabela.length !== 1 || interna.length !== 1)
            throw falha('INVALID_RESPONSE');
        // Os documentos são opcionais, mas seus identificadores publicados devem concordar com o auto exibido.
        for (const link of tabela.find('a[href]').toArray()) {
            const referencias = ($(link).attr('href') || '').matchAll(/[?&](?:nuAutoinfracao|(?:entity\.gemAutoPK\.)?nuAuto)=([^&'"\s);#]*)/gi);
            for (const referencia of referencias) {
                let identificador;
                try {
                    identificador = decodeURIComponent(referencia[1]);
                }
                catch (_a) {
                    throw falha('INVALID_RESPONSE');
                }
                if (identificador !== numero[1])
                    throw falha('INVALID_RESPONSE');
            }
        }
        const campos = new Map();
        for (const linha of interna.find('tr').toArray()) {
            const colunas = $(linha).children('td');
            const rotulo = normalizar(colunas.first().text());
            if (colunas.length !== 2 || !['data', 'local', 'enquadramento', 'infracao'].includes(rotulo) || campos.has(rotulo))
                throw falha('INVALID_RESPONSE');
            campos.set(rotulo, texto(colunas.last().text(), 1000));
        }
        const data = campos.get('data') || '';
        const dataHora = (0, respostaDebitosMG_1.dataInformada)(data);
        if (campos.size !== 4 || !/^\d{2}\/\d{2}\/\d{4} (?:[01]\d|2[0-3]):[0-5]\d$/.test(data) || !dataHora)
            throw falha('INVALID_RESPONSE');
        const ocorrencia = {
            dataHoraMulta: dataHora, dataVencimento: null,
            descricao: `${campos.get('infracao')} (${campos.get('enquadramento')})`,
            fonte: exports.fonteMultasSieSC, identificador: numero[1], linhaDigitavel: null,
            local: campos.get('local'), uf: 'SC', orgaoAutuador: null,
            // O portal separa o histórico da SIE da consulta de débitos no Detran; não informa saldo ou valor nominal aqui.
            valor: null, valorAPagar: null,
        };
        const anterior = autos.get(numero[1]);
        if (anterior && JSON.stringify(anterior) !== JSON.stringify(ocorrencia))
            throw falha('INVALID_RESPONSE');
        autos.set(numero[1], ocorrencia);
    }
    const ocorrencias = [...autos.values()];
    return { fonte: exports.fonteMultasSieSC, ocorrencias, quantidade: ocorrencias.length, totalAPagarConhecido: null };
}
class MultasSieSC {
    async consultar(entrada, renavam) {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) ||
            typeof renavam !== 'string' || !/^\d{11}$/.test(renavam))
            throw falha('INVALID_INPUT');
        const placa = entrada.trim().replace('-', '').toUpperCase();
        const base = origemConsulta();
        const solicitar = criarSessao(base, AbortSignal.timeout(prazoTotal));
        const destino = prepararConsulta(await solicitar(base), base);
        const parametros = new URLSearchParams({ 'entity.cdPlaca': placa, nuRenavam: renavam, nuAuto: '' });
        return lerResultado(await solicitar(destino, parametros), placa);
    }
}
exports.multasSieSC = new MultasSieSC();
