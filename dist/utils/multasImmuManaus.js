"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.multasImmuManaus = exports.descreverErroMultasImmuManaus = exports.fonteMultasImmuManaus = void 0;
const axios_1 = __importDefault(require("axios"));
const cheerio_1 = require("cheerio");
const respostaDebitosMG_1 = require("./respostaDebitosMG");
exports.fonteMultasImmuManaus = 'IMMU-MANAUS';
const enderecoOficial = 'https://portalmobilidade-servicos.prodam.am.gov.br/api/v1/infracoes/consultar';
const prazoTotal = 15000;
const maximoBytes = 2 * 1024 * 1024;
class FalhaImmuManaus extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function falha(tipo) {
    const mensagens = {
        INVALID_INPUT: 'Informe placa válida e Renavam com 11 dígitos em formato de texto.',
        INVALID_RESPONSE: 'O IMMU Manaus não apresentou autos completos e reconhecidos para o veículo.',
        UNAVAILABLE: 'Não foi possível consultar os autos públicos do IMMU Manaus.',
        TIMEOUT: 'A consulta de autos do IMMU Manaus excedeu o prazo.',
        CAPTCHA_REQUIRED: 'O IMMU Manaus exigiu um desafio humano para esta consulta.',
        AUTH_REQUIRED: 'O IMMU Manaus exigiu autenticação ou redirecionamento adicional para esta consulta.',
    };
    return new FalhaImmuManaus(`IMMU_MANAUS_${tipo}`, mensagens[tipo], tipo === 'INVALID_INPUT' ? 400 : tipo === 'TIMEOUT' ? 504 : 502);
}
function descreverErroMultasImmuManaus(erro) {
    const descricao = erro instanceof FalhaImmuManaus ? erro : falha('UNAVAILABLE');
    return { status: descricao.status, code: descricao.code, message: descricao.message };
}
exports.descreverErroMultasImmuManaus = descreverErroMultasImmuManaus;
function origemConsulta() {
    let url;
    try {
        url = new URL(process.env.IMMU_MANAUS_URL || enderecoOficial);
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const oficial = new URL(enderecoOficial);
    if ((!local && url.origin !== oficial.origin) || url.pathname !== oficial.pathname ||
        url.username || url.password || url.search || url.hash)
        throw falha('INVALID_RESPONSE');
    return url;
}
function conferirAcesso(html) {
    const $ = (0, cheerio_1.load)(html);
    const scriptsCaptcha = $('script').toArray().some(el => /\b(?:grecaptcha|hcaptcha|turnstile)\b/i.test($(el).text()));
    if (scriptsCaptcha || $('.h-captcha,.g-recaptcha,.cf-turnstile,#challenge-form,[name="captcha"],[name="g-recaptcha-response"],[name="h-captcha-response"],iframe[src*="captcha"],script[src*="captcha"],script[src*="turnstile"]').length)
        throw falha('CAPTCHA_REQUIRED');
    if ($('input[type="password"],form[action*="acesso.gov.br"]').length)
        throw falha('AUTH_REQUIRED');
    $('script,style').remove();
    const texto = $('body').text().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase();
    if (/verificacao de seguranca|confirme que.{0,15}humano|verifique que.{0,15}humano/.test(texto))
        throw falha('CAPTCHA_REQUIRED');
    if (/(?:entrar|login|autenticar).{0,40}gov\.br/.test(texto))
        throw falha('AUTH_REQUIRED');
}
async function solicitar(url, renavam) {
    const sinal = AbortSignal.timeout(prazoTotal);
    try {
        const resposta = await axios_1.default.get(url.href, {
            params: { codOrgao: '', renavam }, headers: { Accept: 'application/json' },
            signal: sinal, timeout: prazoTotal, maxRedirects: 0, maxContentLength: maximoBytes,
            responseType: 'text', transformResponse: valor => valor, validateStatus: () => true,
        });
        if (resposta.status === 401 || resposta.status >= 300 && resposta.status < 400)
            throw falha('AUTH_REQUIRED');
        if (typeof resposta.data !== 'string')
            throw falha('INVALID_RESPONSE');
        const tipo = String(resposta.headers['content-type'] || '');
        if (/^text\/html\b/i.test(tipo))
            conferirAcesso(resposta.data);
        if (resposta.status !== 200)
            throw falha('UNAVAILABLE');
        if (!/^application\/json\b/i.test(tipo))
            throw falha('INVALID_RESPONSE');
        try {
            return JSON.parse(resposta.data);
        }
        catch (_a) {
            throw falha('INVALID_RESPONSE');
        }
    }
    catch (erro) {
        if (sinal.aborted || axios_1.default.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(erro.code || ''))
            throw falha('TIMEOUT');
        throw erro instanceof FalhaImmuManaus ? erro : falha('UNAVAILABLE');
    }
}
function objeto(valor) {
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor);
}
function texto(valor, limite) {
    if (typeof valor !== 'string' || !valor.trim() || valor.length > limite || /[\u0000-\u001f]/.test(valor))
        throw falha('INVALID_RESPONSE');
    return valor.trim();
}
function valorExibido(valor) {
    if (typeof valor !== 'string' || !/^(?:0|[1-9]\d{0,13})\.\d{2}$/.test(valor))
        throw falha('INVALID_RESPONSE');
    const [inteiros, centavos] = valor.split('.');
    const total = Number(inteiros) * 100 + Number(centavos);
    if (!Number.isSafeInteger(total))
        throw falha('INVALID_RESPONSE');
    return total / 100;
}
function lerAuto(item, placa, renavam) {
    if (!objeto(item) || typeof item.placa !== 'string' || item.placa.replace('-', '').toUpperCase() !== placa ||
        item.renavam !== renavam || item.orgaoAutuador !== '202550' || item.uf !== 'AM' || item.municipio !== 'MANAUS' ||
        typeof item.autoInfracao !== 'string' || !/^[A-Z\d]{4,20}$/.test(item.autoInfracao) ||
        typeof item.codMulta !== 'string' || !/^\d{4}$/.test(item.codMulta) ||
        typeof item.codTipificacao !== 'string' || !/^\d$/.test(item.codTipificacao) ||
        typeof item.situacaoMulta !== 'string' || !['NA', 'NIP'].includes(item.situacaoMulta) ||
        typeof item.dataInfracao !== 'string' || !/^\d{2}\/\d{2}\/\d{4}$/.test(item.dataInfracao) ||
        typeof item.horaInfracao !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item.horaInfracao))
        throw falha('INVALID_RESPONSE');
    const data = (0, respostaDebitosMG_1.dataInformada)(`${item.dataInfracao} ${item.horaInfracao}`);
    if (!data)
        throw falha('INVALID_RESPONSE');
    return {
        dataHoraMulta: data, dataVencimento: null,
        descricao: `${texto(item.descMulta, 500)} (${item.codMulta}-${item.codTipificacao})`,
        fonte: exports.fonteMultasImmuManaus, identificador: item.autoInfracao, linhaDigitavel: null,
        local: texto(item.localInfracao, 1000), uf: 'AM', orgaoAutuador: item.orgaoAutuador,
        // O contrato não documenta composição, vencimento ou saldo; o valor exibido não confirma valor a pagar.
        valor: valorExibido(item.valorMulta), valorAPagar: null,
    };
}
function lerResultado(resposta, placa, renavam) {
    // O código 0137 significa ausência de notificações a emitir e não vincula uma placa ao Renavam consultado.
    if (!objeto(resposta) || resposta.codigo !== '0000' || resposta.mensagem !== 'SUCESSO' ||
        typeof resposta.quantidade !== 'string' || !/^[1-9]\d{0,4}$/.test(resposta.quantidade) ||
        !Array.isArray(resposta.autos) || Number(resposta.quantidade) !== resposta.autos.length)
        throw falha('INVALID_RESPONSE');
    const autos = new Map();
    for (const item of resposta.autos) {
        const ocorrencia = lerAuto(item, placa, renavam);
        const chave = `${ocorrencia.orgaoAutuador}:${ocorrencia.identificador}`;
        const anterior = autos.get(chave);
        if (anterior && (JSON.stringify(anterior.ocorrencia) !== JSON.stringify(ocorrencia) || anterior.situacao !== item.situacaoMulta))
            throw falha('INVALID_RESPONSE');
        autos.set(chave, { ocorrencia, situacao: item.situacaoMulta });
    }
    const ocorrencias = [...autos.values()].map(auto => auto.ocorrencia);
    return { fonte: exports.fonteMultasImmuManaus, ocorrencias, quantidade: ocorrencias.length, totalAPagarConhecido: null };
}
class MultasImmuManaus {
    async consultar(entrada, renavam) {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) ||
            typeof renavam !== 'string' || !/^\d{11}$/.test(renavam))
            throw falha('INVALID_INPUT');
        const placa = entrada.trim().replace('-', '').toUpperCase();
        return lerResultado(await solicitar(origemConsulta(), renavam), placa, renavam);
    }
}
exports.multasImmuManaus = new MultasImmuManaus();
