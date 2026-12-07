import axios from 'axios';
import { load } from 'cheerio';
import { setTimeout as aguardar } from 'node:timers/promises';
import type { OcorrenciaMulta } from './respostaDebitosMG';

export const fonteMultasSitBA = 'SIT-BA';
const enderecoOficial = 'http://smt.derba.ba.gov.br:8180/smt/';
const prazoTotal = 15000;
const maximoBytes = 2 * 1024 * 1024;
type Pagina = ReturnType<typeof load>;
export type ResultadoMultasSitBA = {
    fonte: typeof fonteMultasSitBA;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: number | null;
};

class FalhaSitBA extends Error {
    constructor(readonly code: string, message: string, readonly status = 502) { super(message); }
}

function falha(tipo: 'INVALID_INPUT' | 'INVALID_RESPONSE' | 'UNAVAILABLE' | 'TIMEOUT' | 'CAPTCHA_REQUIRED' | 'AUTH_REQUIRED') {
    const mensagens = {
        INVALID_INPUT: 'Informe placa válida e Renavam com 11 dígitos em formato de texto.',
        INVALID_RESPONSE: 'A SIT-BA não apresentou um resultado completo e reconhecido para o veículo.',
        UNAVAILABLE: 'Não foi possível consultar as multas na SIT-BA.',
        TIMEOUT: 'A consulta de multas da SIT-BA excedeu o prazo.',
        CAPTCHA_REQUIRED: 'A SIT-BA exigiu um desafio humano para esta consulta.',
        AUTH_REQUIRED: 'A SIT-BA exigiu autenticação ou redirecionamento adicional para esta consulta.',
    };
    return new FalhaSitBA(`SIT_BA_${tipo}`, mensagens[tipo], tipo === 'INVALID_INPUT' ? 400 : tipo === 'TIMEOUT' ? 504 : 502);
}

export function descreverErroMultasSitBA(erro: unknown) {
    const descricao = erro instanceof FalhaSitBA ? erro : falha('UNAVAILABLE');
    return { status: descricao.status, code: descricao.code, message: descricao.message };
}

function normalizar(texto: string) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function origemConsulta() {
    let base: URL;
    try { base = new URL(process.env.SIT_BA_URL || enderecoOficial); } catch { throw falha('INVALID_RESPONSE'); }
    const local = base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
    if ((!local && base.origin !== new URL(enderecoOficial).origin) || base.pathname !== '/smt/' || base.username || base.password || base.search || base.hash) throw falha('INVALID_RESPONSE');
    return base;
}

function conferirDestino(destino: string, base: URL, pagina: 'home' | 'consulta') {
    let url: URL;
    try { url = new URL(destino, base); } catch { throw falha('INVALID_RESPONSE'); }
    const caminho = pagina === 'home' ? /^\/smt\/home\.action$/ : /^\/smt\/consulta\.action(?:;jsessionid=[a-z\d._-]{1,200})?$/i;
    if (url.origin !== base.origin || !caminho.test(url.pathname) || url.username || url.password || url.search || url.hash) throw falha('INVALID_RESPONSE');
    return url;
}

function pagina(html: string) {
    const $ = load(html);
    const scriptsCaptcha = $('script').toArray().some(el => /\b(?:grecaptcha|hcaptcha|turnstile)\b/i.test($(el).text()));
    if (scriptsCaptcha || $('.hcaptcha,.h-captcha,.g-recaptcha,.cf-turnstile,#challenge-form,#captcha-img,[name="h-captcha-response"],[name="g-recaptcha-response"],input[name*="captcha" i],img[src*="captcha" i],iframe[src*="captcha" i],script[src*="recaptcha" i],script[src*="hcaptcha" i],script[src*="turnstile" i]').length) throw falha('CAPTCHA_REQUIRED');
    if ($('input[type="password"],form[action*="acesso.gov.br"]').length) throw falha('AUTH_REQUIRED');
    $('script,style').remove();
    const texto = normalizar($('body').text());
    if (/verificacao de seguranca|confirme que.{0,15}humano|verifique que.{0,15}humano|resolva.{0,20}captcha/.test(texto)) throw falha('CAPTCHA_REQUIRED');
    if (/(?:entrar|login|autenticar).{0,40}gov\.br/.test(texto)) throw falha('AUTH_REQUIRED');
    return $;
}

function criarSessao(base: URL, sinal: AbortSignal) {
    const cookies = new Map<string, string>();
    return async (url: URL, parametros?: URLSearchParams): Promise<Pagina> => {
        conferirDestino(url.href, base, url.pathname === '/smt/home.action' ? 'home' : 'consulta');
        try {
            const resposta = await axios.request<string>({
                url: url.href, method: parametros ? 'POST' : 'GET', data: parametros?.toString(),
                headers: {
                    Cookie: [...cookies].map(([nome, valor]) => `${nome}=${valor}`).join('; '), Referer: base.href,
                    ...(parametros ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
                },
                signal: sinal, timeout: prazoTotal, maxRedirects: 0, maxContentLength: maximoBytes,
                responseType: 'text', transformResponse: valor => valor, validateStatus: () => true,
            });
            for (const cookie of resposta.headers['set-cookie'] || []) {
                const par = /^([^=;\s]+)=([^;]*)/.exec(cookie);
                if (par) cookies.set(par[1], par[2]);
            }
            if (resposta.status === 401 || resposta.status >= 300 && resposta.status < 400) throw falha('AUTH_REQUIRED');
            if (typeof resposta.data !== 'string' || !/^text\/html\b/i.test(String(resposta.headers['content-type'] || ''))) throw falha('INVALID_RESPONSE');
            const $ = pagina(resposta.data);
            if (resposta.status !== 200) throw falha('UNAVAILABLE');
            return $;
        } catch (erro) {
            if (sinal.aborted || axios.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(erro.code || '')) throw falha('TIMEOUT');
            throw erro instanceof FalhaSitBA ? erro : falha('UNAVAILABLE');
        }
    };
}

function prepararConsulta($: Pagina, base: URL, placa: string, renavam: string) {
    const form = $('[name="veiculo.nuPlaca"]').closest('form');
    if (form.length !== 1 || normalizar(form.attr('method') || '') !== 'post' ||
        form.find('[name="veiculo.nuPlaca"]').length !== 1 || form.find('[name="veiculo.nuRenavam"]').length !== 1 ||
        form.find('[name="struts.token.name"]').length !== 1 || form.find('[name="token"]').length !== 1 ||
        form.find('[name="struts.token.name"]').val() !== 'token' || form.find('[name="acao"]').val() !== 'Consultar') throw falha('INVALID_RESPONSE');
    const token = form.find('[name="token"]').val();
    if (typeof token !== 'string' || !token || token.length > 512) throw falha('INVALID_RESPONSE');
    const destino = conferirDestino(form.attr('action') || '', base, 'consulta');
    return {
        destino,
        parametros: new URLSearchParams({ 'veiculo.nuPlaca': placa, 'veiculo.nuRenavam': renavam, acao: 'Consultar', 'struts.token.name': 'token', token }),
    };
}

function proximaLeitura($: Pagina, destino: URL, base: URL) {
    const metas = $('meta[http-equiv]').filter((_, el) => normalizar($(el).attr('http-equiv') || '') === 'refresh');
    if (!metas.length) return null;
    const conteudo = /^(\d+)(?:\s*;\s*(?:url\s*=\s*(.+))?)?$/i.exec((metas.attr('content') || '').trim());
    if (metas.length !== 1 || !conteudo || !normalizar($('#main').text()).includes('aguarde, estamos processando sua consulta.')) throw falha('INVALID_RESPONSE');
    const proximo = conferirDestino(conteudo[2]?.replace(/^['"]|['"]$/g, '') || destino.href, base, 'consulta');
    if (proximo.href !== destino.href) throw falha('INVALID_RESPONSE');
    const segundos = Number(conteudo[1]);
    if (!Number.isSafeInteger(segundos) || segundos > prazoTotal / 1000) throw falha('INVALID_RESPONSE');
    return Math.max(100, segundos * 1000);
}

function lerResultado($: Pagina, placa: string, renavam: string): ResultadoMultasSitBA {
    const quadro = $('#main .nadaConsta');
    const texto = quadro.find('.textoNadaConsta');
    const declaracao = /^ate a presente data, nada consta para renavam (\d{1,11}) e placa ([a-z]{3}-?\d[a-z\d]\d{2}) notificacao de autuacao de infracao de transito e notificacao de imposicao de penalidade emitida pela sit - superintendencia de infraestrutura de transportes da bahia\.(?: caso haja duvidas, entre em contato conosco:.*)?$/.exec(normalizar(texto.text()));
    // As cinco amostras reais foram negativas. Um formato positivo ainda não validado deve falhar, nunca virar zero.
    if ($('#main').length !== 1 || quadro.length !== 1 || texto.length !== 1 || texto.find('b').length !== 2 ||
        normalizar(quadro.find('.tituloNadaConsta').text()) !== 'nada consta' || $('#main table').length ||
        normalizar($('#main').text()) !== normalizar(quadro.text()) ||
        !declaracao || declaracao[1].padStart(11, '0') !== renavam || declaracao[2].replace('-', '').toUpperCase() !== placa) throw falha('INVALID_RESPONSE');
    return { fonte: fonteMultasSitBA, ocorrencias: [], quantidade: 0, totalAPagarConhecido: 0 };
}

class MultasSitBA {
    async consultar(entrada: string, renavam: string): Promise<ResultadoMultasSitBA> {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) || typeof renavam !== 'string' || !/^\d{11}$/.test(renavam)) throw falha('INVALID_INPUT');
        const placa = entrada.trim().replace('-', '').toUpperCase();
        const base = origemConsulta();
        const sinal = AbortSignal.timeout(prazoTotal);
        const solicitar = criarSessao(base, sinal);
        const inicio = await solicitar(new URL('home.action', base));
        const { destino, parametros } = prepararConsulta(inicio, base, placa, renavam);
        let resultado = await solicitar(destino, parametros);
        for (;;) {
            const intervalo = proximaLeitura(resultado, destino, base);
            if (intervalo === null) return lerResultado(resultado, placa, renavam);
            try { await aguardar(intervalo, undefined, { signal: sinal }); } catch { throw falha('TIMEOUT'); }
            resultado = await solicitar(destino);
        }
    }
}

export const multasSitBA = new MultasSitBA();
