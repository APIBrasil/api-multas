"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.pr = exports.descreverErroDetranPR = void 0;
const axios_1 = __importDefault(require("axios"));
const origemOficial = 'https://www.wsutils.detran.pr.gov.br';
const serviceUrl = 'https://www.detran.pr.gov.br/servicos/Transporte-e-Transito/Veiculos/Consultar-extrato-de-veiculo-0A30boka';
const prazoTotal = 15000;
const maximoBytes = 2 * 1024 * 1024;
class FalhaDetranPR extends Error {
    constructor(code, message, status) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function falha(tipo) {
    const mensagens = {
        INVALID_INPUT: 'Informe o Renavam com 9 a 11 dígitos em formato de texto.',
        CONFIG_ERROR: 'A configuração PR_URL está ausente ou não aponta para uma origem permitida do DETRAN PR.',
        UPSTREAM_AUTH_REQUIRED: 'O DETRAN PR negou acesso ou exigiu redirecionamento adicional. O token desta API não concede permissão no DETRAN. Consulte o serviço oficial para continuar.',
        INVALID_RESPONSE: 'O DETRAN PR não apresentou uma resposta JSON válida para a consulta legada.',
        UNAVAILABLE: 'Não foi possível concluir a consulta ao DETRAN PR.',
        TIMEOUT: 'A consulta ao DETRAN PR excedeu o prazo.',
    };
    const status = tipo === 'INVALID_INPUT' ? 400 : tipo === 'CONFIG_ERROR' ? 500 : tipo === 'TIMEOUT' ? 504 : 502;
    return new FalhaDetranPR(`PR_${tipo}`, mensagens[tipo], status);
}
function descreverErroDetranPR(erro) {
    const descricao = erro instanceof FalhaDetranPR ? erro : falha('UNAVAILABLE');
    return {
        status: descricao.status, code: descricao.code, message: descricao.message,
        ...(descricao.code === 'PR_UPSTREAM_AUTH_REQUIRED' && { service_url: serviceUrl }),
    };
}
exports.descreverErroDetranPR = descreverErroDetranPR;
function normalizarRenavam(entrada) {
    if (typeof entrada !== 'string' || !/^\d{9,11}$/.test(entrada.trim()))
        throw falha('INVALID_INPUT');
    return entrada.trim().padStart(11, '0');
}
function enderecoConsulta() {
    let url;
    try {
        url = new URL(process.env.PR_URL || '');
    }
    catch (_a) {
        throw falha('CONFIG_ERROR');
    }
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!local && url.origin !== origemOficial) || url.username || url.password || url.search || url.hash) {
        throw falha('CONFIG_ERROR');
    }
    return url;
}
function interpretarResposta(texto) {
    let resposta;
    try {
        resposta = JSON.parse(texto);
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    if (resposta === null || typeof resposta !== 'object')
        throw falha('INVALID_RESPONSE');
    if (!Array.isArray(resposta)) {
        const objeto = resposta;
        const mensagens = [objeto.message, objeto.mensagem, objeto.localizedMessage, objeto.error, objeto.erro]
            .filter((valor) => typeof valor === 'string').join(' ')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (/permissao negada|acesso negado|nao autorizado|unauthorized|forbidden/.test(mensagens)) {
            throw falha('UPSTREAM_AUTH_REQUIRED');
        }
        if (objeto.error || objeto.erro || objeto.success === false || objeto.sucesso === false) {
            throw falha('INVALID_RESPONSE');
        }
    }
    // Sem amostra positiva atual, preservamos o JSON legado sem inferir multas ou saldo.
    return resposta;
}
async function solicitar(url, renavam) {
    const sinal = AbortSignal.timeout(prazoTotal);
    try {
        const resposta = await axios_1.default.get(url.href, {
            params: { renavam }, headers: { Accept: 'application/json' },
            signal: sinal, timeout: prazoTotal, maxRedirects: 0, maxContentLength: maximoBytes,
            responseType: 'text', transformResponse: valor => valor, validateStatus: () => true,
        });
        if ([401, 403].includes(resposta.status) || resposta.status >= 300 && resposta.status < 400) {
            throw falha('UPSTREAM_AUTH_REQUIRED');
        }
        if (resposta.status !== 200)
            throw falha('UNAVAILABLE');
        if (typeof resposta.data !== 'string' || !/^application\/json\b/i.test(String(resposta.headers['content-type'] || ''))) {
            throw falha('INVALID_RESPONSE');
        }
        return interpretarResposta(resposta.data);
    }
    catch (erro) {
        if (sinal.aborted || axios_1.default.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(erro.code || '')) {
            throw falha('TIMEOUT');
        }
        throw erro instanceof FalhaDetranPR ? erro : falha('UNAVAILABLE');
    }
}
class Pr {
    constructor() {
        this.index = async (req, res) => {
            var _a;
            try {
                return res.status(200).json(await this.scrap((_a = req.body) === null || _a === void 0 ? void 0 : _a.renavam));
            }
            catch (erro) {
                const { status, ...descricao } = descreverErroDetranPR(erro);
                return res.status(status).json(descricao);
            }
        };
        this.scrap = async (entrada) => {
            const renavam = normalizarRenavam(entrada);
            return solicitar(enderecoConsulta(), renavam);
        };
    }
}
exports.pr = new Pr();
