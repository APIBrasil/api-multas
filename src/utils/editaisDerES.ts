import axios from 'axios';
import { load } from 'cheerio';
import { dataValida } from './periodoDiarioMG';
import { dataInformada, OcorrenciaMulta } from './respostaDebitosMG';

const enderecoOficial = 'https://servicos.der.es.gov.br/notificacoesTransito.aspx';
const caminhoConsulta = '/ajax/ajaxConsultaInfracao.aspx';
const prazoTotal = 15000;
const maximoBytes = 2 * 1024 * 1024;
export const fonteEditaisDerES = 'DER-ES-EDITAIS';
export type ResultadoEditaisDerES = {
    fonte: typeof fonteEditaisDerES;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: null;
};

class FalhaEditaisDerES extends Error {
    constructor(readonly code: string, message: string, readonly status = 502) { super(message); }
}

function falha(tipo: 'INVALID_INPUT' | 'INVALID_RESPONSE' | 'UNAVAILABLE' | 'TIMEOUT' | 'CAPTCHA_REQUIRED' | 'AUTH_REQUIRED' | 'OUT_OF_COVERAGE') {
    const mensagens = {
        INVALID_INPUT: 'Informe placa válida e período real em ordem cronológica.',
        INVALID_RESPONSE: 'O acervo do DER-ES não apresentou uma resposta completa e reconhecida.',
        UNAVAILABLE: 'Não foi possível consultar os editais públicos do DER-ES.',
        TIMEOUT: 'A consulta aos editais do DER-ES excedeu o prazo.',
        CAPTCHA_REQUIRED: 'O acervo do DER-ES exigiu um desafio humano.',
        AUTH_REQUIRED: 'O acervo do DER-ES exigiu autenticação adicional.',
        OUT_OF_COVERAGE: 'O período solicitado é anterior à cobertura declarada pelo acervo do DER-ES.',
    };
    return new FalhaEditaisDerES(`DER_ES_EDITAIS_${tipo}`, mensagens[tipo], tipo === 'TIMEOUT' ? 504 : tipo === 'INVALID_INPUT' ? 400 : 502);
}

export function descreverErroEditaisDerES(erro: unknown) {
    const descricao = erro instanceof FalhaEditaisDerES ? erro : falha('UNAVAILABLE');
    return { status: descricao.status, code: descricao.code, message: descricao.message };
}

function normalizar(texto: string) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function origemConsulta() {
    let url: URL;
    try { url = new URL(process.env.DER_ES_EDITAIS_URL || enderecoOficial); } catch { throw falha('INVALID_RESPONSE'); }
    const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if ((!local && url.origin !== new URL(enderecoOficial).origin) || url.pathname !== '/notificacoesTransito.aspx' ||
        url.username || url.password || url.search || url.hash) throw falha('INVALID_RESPONSE');
    return url;
}

function conferirAcesso(html: string) {
    const $ = load(html);
    if ($('.h-captcha,.g-recaptcha,.cf-turnstile,#challenge-form,[name="captcha"],[name="g-recaptcha-response"],[name="h-captcha-response"],img[src*="captcha"],iframe[src*="captcha"],script[src*="captcha"],script[src*="turnstile"]').length) throw falha('CAPTCHA_REQUIRED');
    if ($('input[type="password"],form[action*="acesso.gov.br"]').length) throw falha('AUTH_REQUIRED');
    $('script,style').remove();
    const texto = normalizar($('body').text());
    if (/confirme que.{0,15}humano|verifique que.{0,15}humano|verificacao de seguranca/.test(texto)) throw falha('CAPTCHA_REQUIRED');
    if (/entrar com (?:o )?gov\.br|login obrigatorio/.test(texto)) throw falha('AUTH_REQUIRED');
    return $;
}

function criarSessao(base: URL) {
    const sinal = AbortSignal.timeout(prazoTotal);
    const cookies = new Map<string, string>();
    return async (parametros?: URLSearchParams): Promise<string> => {
        try {
            const resposta = await axios.request<string>({
                url: parametros ? new URL(caminhoConsulta, base).href : base.href,
                method: parametros ? 'POST' : 'GET', data: parametros?.toString(),
                headers: {
                    Referer: base.href, Cookie: [...cookies].map(([nome, valor]) => `${nome}=${valor}`).join('; '),
                    ...(parametros ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' } : {}),
                },
                signal: sinal, timeout: 0, maxRedirects: 0, maxContentLength: maximoBytes,
                responseType: 'text', transformResponse: valor => valor, validateStatus: () => true,
            });
            if (typeof resposta.data !== 'string') throw falha('INVALID_RESPONSE');
            const tipo = String(resposta.headers['content-type'] || '');
            if (/^text\/html\b/i.test(tipo)) conferirAcesso(resposta.data);
            if (resposta.status === 401 || resposta.status >= 300 && resposta.status < 400) throw falha('AUTH_REQUIRED');
            if (resposta.status !== 200) throw falha('UNAVAILABLE');
            // O endpoint oficial entrega JSON como text/html; validar o corpo impede aceitar uma tela de erro como lista vazia.
            if (!(parametros ? /^(?:text\/html|application\/json)\b/i : /^text\/html\b/i).test(tipo)) throw falha('INVALID_RESPONSE');
            for (const cookie of resposta.headers['set-cookie'] || []) {
                const par = /^([^=;\s]+)=([^;]*)/.exec(cookie);
                if (par) cookies.set(par[1], par[2]);
            }
            return resposta.data;
        } catch (erro) {
            if (sinal.aborted || axios.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(erro.code || '')) throw falha('TIMEOUT');
            throw erro instanceof FalhaEditaisDerES ? erro : falha('UNAVAILABLE');
        }
    };
}

function conferirFormulario(html: string, base: URL) {
    const $ = conferirAcesso(html);
    const form = $('#formserver');
    let acao: URL;
    try { acao = new URL(form.attr('action') || '', base); } catch { throw falha('INVALID_RESPONSE'); }
    if (form.length !== 1 || normalizar(form.attr('method') || '') !== 'post' ||
        acao.href !== base.href || form.find('#txtplaca').length !== 1 ||
        !/ajax\/ajaxConsultaInfracao\.aspx/.test(html) || !html.includes('acao=consultaPlaca')) throw falha('INVALID_RESPONSE');
    const cobertura = /publicadas a partir de (\d{2}\/\d{2}\/\d{4})/.exec(normalizar($('body').text()));
    const inicio = cobertura && dataInformada(cobertura[1]);
    if (!inicio) throw falha('INVALID_RESPONSE');
    return inicio;
}

function nominal(valor: unknown): number | null {
    if (valor === '') return null;
    if (typeof valor !== 'string') throw falha('INVALID_RESPONSE');
    const partes = /^(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})$/.exec(valor.trim());
    if (!partes) throw falha('INVALID_RESPONSE');
    const centavos = Number(partes[1].replace(/\./g, '')) * 100 + Number(partes[2]);
    if (!Number.isSafeInteger(centavos)) throw falha('INVALID_RESPONSE');
    return centavos / 100;
}

function lerResultado(texto: string, placa: string, inicioAcervo: string, dataInicial: string, dataFinal: string): ResultadoEditaisDerES {
    let resposta: any;
    try { resposta = JSON.parse(texto); } catch { throw falha('INVALID_RESPONSE'); }
    if (!resposta || typeof resposta !== 'object' || resposta.status?.status !== 'ok' || resposta.status.message !== '' ||
        !Array.isArray(resposta.infracoes) || Object.keys(resposta).some(chave => !['status', 'infracoes'].includes(chave))) throw falha('INVALID_RESPONSE');
    const autos = new Map<string, OcorrenciaMulta>();
    for (const item of resposta.infracoes) {
        if (!item || typeof item !== 'object' || ['placa', 'nauto', 'data', 'codinfracao', 'edital', 'datapublicacao', 'tipoinformacao', 'valor']
            .some(campo => typeof item[campo] !== 'string')) throw falha('INVALID_RESPONSE');
        const data = dataInformada(item.data);
        const publicacao = dataInformada(item.datapublicacao)?.slice(0, 10);
        const tipo = normalizar(item.tipoinformacao);
        if (item.placa.trim().toUpperCase().replace('-', '') !== placa || !/^[A-Z\d]{4,20}$/.test(item.nauto) ||
            !/^\d{3}-\d\/\d{2}$/.test(item.codinfracao) || !item.edital.trim() || item.edital.length > 200 ||
            !data || !publicacao || data.slice(0, 10) > publicacao || publicacao < inicioAcervo ||
            !['autuacao', 'penalidade'].includes(tipo)) throw falha('INVALID_RESPONSE');
        const valor = nominal(item.valor);
        if (publicacao < dataInicial || publicacao > dataFinal) continue;
        const ocorrencia: OcorrenciaMulta = {
            dataHoraMulta: data, dataVencimento: null, descricao: `Enquadramento: ${item.codinfracao}`,
            fonte: fonteEditaisDerES, identificador: item.nauto, linhaDigitavel: null, local: null,
            uf: 'ES', orgaoAutuador: '108200', valor: tipo === 'penalidade' ? valor : null, valorAPagar: null,
        };
        const anterior = autos.get(item.nauto);
        if (anterior && (anterior.dataHoraMulta !== ocorrencia.dataHoraMulta || anterior.descricao !== ocorrencia.descricao ||
            anterior.valor !== null && ocorrencia.valor !== null && anterior.valor !== ocorrencia.valor)) throw falha('INVALID_RESPONSE');
        if (!anterior || anterior.valor === null) autos.set(item.nauto, ocorrencia);
    }
    const ocorrencias = [...autos.values()];
    return { fonte: fonteEditaisDerES, ocorrencias, quantidade: ocorrencias.length, totalAPagarConhecido: null };
}

class EditaisDerES {
    /** O período seleciona publicações de editais; a data e o valor do auto não representam cobrança atual. */
    async consultar(entrada: string, dataInicial: string, dataFinal: string): Promise<ResultadoEditaisDerES> {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) ||
            !dataValida(dataInicial) || !dataValida(dataFinal) || dataInicial > dataFinal) throw falha('INVALID_INPUT');
        const placa = entrada.trim().replace('-', '').toUpperCase();
        const base = origemConsulta();
        const solicitar = criarSessao(base);
        const inicioAcervo = conferirFormulario(await solicitar(), base);
        if (dataFinal < inicioAcervo) throw falha('OUT_OF_COVERAGE');
        const parametros = new URLSearchParams({ acao: 'consultaPlaca', txtplaca: placa });
        return lerResultado(await solicitar(parametros), placa, inicioAcervo, dataInicial, dataFinal);
    }
}

export const editaisDerES = new EditaisDerES();
