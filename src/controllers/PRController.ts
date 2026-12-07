import axios from 'axios';
import { Request, Response } from 'express';

const origemOficial = 'https://www.wsutils.detran.pr.gov.br';
const serviceUrl = 'https://www.detran.pr.gov.br/servicos/Transporte-e-Transito/Veiculos/Consultar-extrato-de-veiculo-0A30boka';
const prazoTotal = 15000;
const maximoBytes = 2 * 1024 * 1024;
type TipoFalha = 'INVALID_INPUT' | 'CONFIG_ERROR' | 'UPSTREAM_AUTH_REQUIRED' | 'INVALID_RESPONSE' | 'UNAVAILABLE' | 'TIMEOUT';

class FalhaDetranPR extends Error {
    constructor(readonly code: string, message: string, readonly status: number) { super(message); }
}

function falha(tipo: TipoFalha) {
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

export function descreverErroDetranPR(erro: unknown) {
    const descricao = erro instanceof FalhaDetranPR ? erro : falha('UNAVAILABLE');
    return {
        status: descricao.status, code: descricao.code, message: descricao.message,
        ...(descricao.code === 'PR_UPSTREAM_AUTH_REQUIRED' && { service_url: serviceUrl }),
    };
}

function normalizarRenavam(entrada: unknown): string {
    if (typeof entrada !== 'string' || !/^\d{9,11}$/.test(entrada.trim())) throw falha('INVALID_INPUT');
    return entrada.trim().padStart(11, '0');
}

function enderecoConsulta(): URL {
    let url: URL;
    try { url = new URL(process.env.PR_URL || ''); } catch { throw falha('CONFIG_ERROR'); }
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!local && url.origin !== origemOficial) || url.username || url.password || url.search || url.hash) {
        throw falha('CONFIG_ERROR');
    }
    return url;
}

function interpretarResposta(texto: string): unknown {
    let resposta: unknown;
    try { resposta = JSON.parse(texto); } catch { throw falha('INVALID_RESPONSE'); }
    if (resposta === null || typeof resposta !== 'object') throw falha('INVALID_RESPONSE');
    if (!Array.isArray(resposta)) {
        const objeto = resposta as Record<string, unknown>;
        const mensagens = [objeto.message, objeto.mensagem, objeto.localizedMessage, objeto.error, objeto.erro]
            .filter((valor): valor is string => typeof valor === 'string').join(' ')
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

async function solicitar(url: URL, renavam: string): Promise<unknown> {
    const sinal = AbortSignal.timeout(prazoTotal);
    try {
        const resposta = await axios.get<string>(url.href, {
            params: { renavam }, headers: { Accept: 'application/json' },
            signal: sinal, timeout: prazoTotal, maxRedirects: 0, maxContentLength: maximoBytes,
            responseType: 'text', transformResponse: valor => valor, validateStatus: () => true,
        });
        if ([401, 403].includes(resposta.status) || resposta.status >= 300 && resposta.status < 400) {
            throw falha('UPSTREAM_AUTH_REQUIRED');
        }
        if (resposta.status !== 200) throw falha('UNAVAILABLE');
        if (typeof resposta.data !== 'string' || !/^application\/json\b/i.test(String(resposta.headers['content-type'] || ''))) {
            throw falha('INVALID_RESPONSE');
        }
        return interpretarResposta(resposta.data);
    } catch (erro) {
        if (sinal.aborted || axios.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(erro.code || '')) {
            throw falha('TIMEOUT');
        }
        throw erro instanceof FalhaDetranPR ? erro : falha('UNAVAILABLE');
    }
}

class Pr {
    index = async (req: Request, res: Response) => {
        try {
            return res.status(200).json(await this.scrap(req.body?.renavam));
        } catch (erro) {
            const { status, ...descricao } = descreverErroDetranPR(erro);
            return res.status(status).json(descricao);
        }
    };

    scrap = async (entrada: string): Promise<unknown> => {
        const renavam = normalizarRenavam(entrada);
        return solicitar(enderecoConsulta(), renavam);
    };
}

export const pr = new Pr();
