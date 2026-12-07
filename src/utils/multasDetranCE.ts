import axios from 'axios';
import { load } from 'cheerio';
import { Agent } from 'node:https';
import tls from 'node:tls';
import { dataInformada, OcorrenciaMulta } from './respostaDebitosMG';

export const fonteMultasDetranCE = 'DETRAN-CE';
const enderecoOficial = 'https://sistemas.detran.ce.gov.br/central/';
const prazoTotal = 15000;
const maximoBytes = 2 * 1024 * 1024;
const maximoAutos = 2000;
type Pagina = ReturnType<typeof load>;
export type ResultadoMultasDetranCE = {
    fonte: typeof fonteMultasDetranCE;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: number | null;
};

class FalhaDetranCE extends Error {
    constructor(readonly code: string, message: string, readonly status = 502) { super(message); }
}

function falha(tipo: 'INVALID_RESPONSE' | 'UNAVAILABLE' | 'TIMEOUT' | 'CAPTCHA_REQUIRED' | 'AUTH_REQUIRED' | 'VEHICLE_NOT_FOUND' | 'INVALID_INPUT') {
    const mensagens = {
        INVALID_RESPONSE: 'O DETRAN-CE não apresentou uma consulta completa e reconhecida para o veículo.',
        UNAVAILABLE: 'Não foi possível consultar as multas no DETRAN-CE.',
        TIMEOUT: 'A consulta de multas do DETRAN-CE excedeu o prazo.',
        CAPTCHA_REQUIRED: 'O DETRAN-CE exigiu um desafio humano para esta consulta.',
        AUTH_REQUIRED: 'O DETRAN-CE exigiu autenticação adicional para esta consulta.',
        VEHICLE_NOT_FOUND: 'O DETRAN-CE não reconheceu o veículo com os dados informados.',
        INVALID_INPUT: 'Informe placa válida e Renavam com 11 dígitos em formato de texto.',
    };
    return new FalhaDetranCE(`DETRAN_CE_${tipo}`, mensagens[tipo], tipo === 'TIMEOUT' ? 504 : tipo === 'INVALID_INPUT' ? 400 : 502);
}

export function descreverErroMultasDetranCE(erro: unknown) {
    const descricao = erro instanceof FalhaDetranCE ? erro : falha('UNAVAILABLE');
    return { status: descricao.status, code: descricao.code, message: descricao.message };
}

function normalizar(texto: string) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function origemConsulta() {
    const base = new URL(process.env.DETRAN_CE_URL || enderecoOficial);
    const local = base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
    if ((!local && base.origin !== new URL(enderecoOficial).origin) || base.pathname !== '/central/' || base.username || base.password || base.search || base.hash) throw falha('INVALID_RESPONSE');
    return base;
}

function conferirAcesso($: Pagina) {
    if ($('.hcaptcha,.h-captcha,.g-recaptcha,.cf-turnstile,#challenge-form,#captcha-img,.captcha-field,[name="h-captcha-response"],[name="g-recaptcha-response"]').length) throw falha('CAPTCHA_REQUIRED');
    if ($('input[type="password"],form[action*="acesso.gov.br"]').length) throw falha('AUTH_REQUIRED');
    $('script,style').remove();
    if (/confirme que.{0,15}humano|verifique que.{0,15}humano/.test(normalizar($('body').text()))) throw falha('CAPTCHA_REQUIRED');
}

function pagina(html: string) {
    const $ = load(html);
    conferirAcesso($);
    return $;
}

function criarSessao(base: URL) {
    const cookies = new Map<string, string>();
    const sinal = AbortSignal.timeout(prazoTotal);
    // O certificado oficial também é validado pelas CAs do sistema, como ocorre no navegador; nunca desabilitamos TLS.
    const obterCAs = (tls as typeof tls & { getCACertificates?: (tipo: 'default' | 'system') => string[] }).getCACertificates;
    const agente = new Agent({ ca: obterCAs ? [...obterCAs('default'), ...obterCAs('system')] : undefined });
    return async (caminho: string, parametros?: URLSearchParams, json = false): Promise<string> => {
        try {
            const resposta = await axios.request<string>({
                url: new URL(caminho, base).href, method: parametros ? 'POST' : 'GET', data: parametros?.toString(),
                headers: {
                    Cookie: [...cookies].map(([nome, valor]) => `${nome}=${valor}`).join('; '),
                    Referer: base.href, 'X-Requested-With': 'XMLHttpRequest',
                    ...(parametros ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' } : {}),
                },
                httpsAgent: agente, signal: sinal, timeout: prazoTotal, maxRedirects: 0, maxContentLength: maximoBytes,
                responseType: 'text', transformResponse: valor => valor, validateStatus: () => true,
            });
            for (const cookie of resposta.headers['set-cookie'] || []) {
                const par = /^([^=;\s]+)=([^;]*)/.exec(cookie);
                if (par) cookies.set(par[1], par[2]);
            }
            const tipo = String(resposta.headers['content-type'] || '');
            if (typeof resposta.data !== 'string') throw falha('INVALID_RESPONSE');
            if (/^text\/html\b/i.test(tipo)) conferirAcesso(load(resposta.data));
            if (resposta.status === 401 || resposta.status >= 300 && resposta.status < 400) throw falha('AUTH_REQUIRED');
            if (resposta.status !== 200) throw falha('UNAVAILABLE');
            if (!(json ? /^application\/json\b/i : /^text\/html\b/i).test(tipo)) throw falha('INVALID_RESPONSE');
            return resposta.data;
        } catch (erro) {
            if (sinal.aborted || axios.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(erro.code || '')) throw falha('TIMEOUT');
            throw erro instanceof FalhaDetranCE ? erro : falha('UNAVAILABLE');
        }
    };
}

function parametrosConsulta($: Pagina, base: URL, placa: string, renavam: string) {
    const form = $('input[name="authenticity_token"]').closest('form');
    const token = form.find('input[name="authenticity_token"]').val();
    if (form.length !== 1 || typeof token !== 'string' || !token ||
        normalizar(form.attr('method') || '') !== 'post' ||
        new URL(form.attr('action') || '', base).href !== new URL('veiculos/login', base).href ||
        form.find('[name="veiculo[placa]"]').length !== 1 || form.find('[name="veiculo[renavam_chassi]"]').length !== 1) throw falha('INVALID_RESPONSE');
    return new URLSearchParams({ authenticity_token: token, 'veiculo[tipo_formulario]': '1', 'veiculo[placa]': placa, 'veiculo[renavam_chassi]': renavam, 'veiculo[chassi]': '' });
}

function conferirSessao(texto: string) {
    let resultado: { status?: unknown; errors?: unknown };
    try { resultado = JSON.parse(texto); } catch { throw falha('INVALID_RESPONSE'); }
    if (!resultado || typeof resultado !== 'object') throw falha('INVALID_RESPONSE');
    if (resultado.status === 'succ') return;
    const erros = normalizar(JSON.stringify(resultado.errors || ''));
    if (/captcha|desafio humano/.test(erros)) throw falha('CAPTCHA_REQUIRED');
    if (/gov\.br|autenticacao|login|senha/.test(erros)) throw falha('AUTH_REQUIRED');
    if (/(veiculo|placa|renavam).{0,80}(nao encontrad|nao localizad|nao cadastrad|invalido|invalida|inexistent|nao confer)/.test(erros)) throw falha('VEHICLE_NOT_FOUND');
    throw falha(resultado.status === 'fail' ? 'UNAVAILABLE' : 'INVALID_RESPONSE');
}

function conferirPrincipal($: Pagina, placa: string, renavam: string) {
    const cabecalhos = $('h3').toArray().map(el => normalizar($(el).text()));
    if (!cabecalhos.includes(`servicos referentes ao veiculo de placa ${placa.toLowerCase()}`)) throw falha('INVALID_RESPONSE');
    const placas = $('[data-placa]').toArray().map(el => ($(el).attr('data-placa') || '').replace('-', '').toUpperCase()).filter(Boolean);
    if (!placas.length || placas.some(valor => valor !== placa)) throw falha('INVALID_RESPONSE');
    const campos = $('body,div,p,span,td,th,dt,dd,label').toArray().map(el => $(el).text()).join(' ');
    const renavams = [...normalizar(campos).matchAll(/\brenavam\s*:?\s*(\d{9,11})\b/g)].map(item => item[1]);
    $('[data-renavam],input[name="renavam"]').each((_, el) => {
        const valor = $(el).attr('data-renavam') || $(el).val();
        if (typeof valor === 'string' && valor.trim()) renavams.push(valor.trim());
    });
    if (renavams.some(valor => valor.padStart(11, '0') !== renavam)) throw falha('INVALID_RESPONSE');
    const quadro = $('[data-placa]').filter((_, el) => $(el).hasClass('multas') || normalizar($(el).attr('data-title') || '') === 'veiculo - emissao de multas');
    if (quadro.length !== 1) throw falha('INVALID_RESPONSE');
    const texto = normalizar(quadro.text());
    if (/^(?:o|seu) veiculo nao possui multas\.?$/.test(texto)) return 0;
    const quantidade = /^o veiculo possui (\d+) multas?\b/.exec(texto);
    if (!quantidade || Number(quantidade[1]) < 1 || Number(quantidade[1]) > maximoAutos) throw falha('INVALID_RESPONSE');
    return Number(quantidade[1]);
}

function centavos(texto: string): number | null {
    const valor = texto.trim();
    if (!valor || /^(?:--|-|nao informado)$/i.test(normalizar(valor))) return null;
    const partes = /^R\$\s*((?:\d{1,3}(?:\.\d{3})+|\d+)),(\d{2})$/.exec(valor);
    if (!partes) throw falha('INVALID_RESPONSE');
    const numero = Number(partes[1].replace(/\./g, '')) * 100 + Number(partes[2]);
    if (!Number.isSafeInteger(numero)) throw falha('INVALID_RESPONSE');
    return numero;
}

function lerAutos($: Pagina, quantidade: number): ResultadoMultasDetranCE {
    if ($('.pagination,.paginacao,[rel="next"]').length || $('a[href]').toArray().some(el => /[?&](?:page|pagina)=\d+/.test($(el).attr('href') || ''))) throw falha('INVALID_RESPONSE');
    const tabela = $('#emissao-multas');
    const cabecalho = tabela.find('thead th').toArray().map(el => normalizar($(el).text())).join('|');
    if (tabela.length !== 1 || cabecalho !== '#|ait|ait originaria|motivo|data infracao|data vencimento|valor|valor a pagar') throw falha('INVALID_RESPONSE');
    const linhas = tabela.find('tr').filter((_, el) => $(el).children('td').length === 8);
    if (linhas.length !== quantidade || tabela.find('input[type="checkbox"]').length !== quantidade) throw falha('INVALID_RESPONSE');
    const ocorrencias: OcorrenciaMulta[] = [];
    const identificadores = new Set<string>();
    let soma = 0;
    let valoresConhecidos = 0;
    for (const linha of linhas.toArray()) {
        const celulas = $(linha).children('td');
        const valores = celulas.toArray().map(el => $(el).text().trim());
        const ait = valores[1];
        const checkbox = celulas.eq(0).find('input[type="checkbox"]');
        const partes = /^(\d{1,6})\*([A-Z\d]{4,20})\*\d{4}\*\d+$/.exec(String(checkbox.val() || ''));
        const orgaoAutuador = partes?.[1].padStart(6, '0') || '';
        const identidade = `${orgaoAutuador}:${ait}`;
        const data = dataInformada(valores[4]);
        const vencimento = dataInformada(valores[5]);
        if (!/^[A-Z\d]{4,20}$/.test(ait) || identificadores.has(identidade) || checkbox.length !== 1 ||
            checkbox.attr('name') !== `multas[${ait}]` || partes?.[2] !== ait || !data || !vencimento || !valores[3]) throw falha('INVALID_RESPONSE');
        const nominal = centavos(valores[6]);
        const pagar = centavos(valores[7]);
        const valorCheckbox = checkbox.attr('data-valor');
        if (valorCheckbox !== undefined && (!/^\d+\.\d{2}$/.test(valorCheckbox) || pagar === null || Math.round(Number(valorCheckbox) * 100) !== pagar)) throw falha('INVALID_RESPONSE');
        if (pagar !== null) { soma += pagar; valoresConhecidos++; }
        if (!Number.isSafeInteger(soma)) throw falha('INVALID_RESPONSE');
        identificadores.add(identidade);
        ocorrencias.push({ identificador: ait, fonte: fonteMultasDetranCE, orgaoAutuador, dataHoraMulta: data, dataVencimento: vencimento, descricao: valores[3], valor: nominal === null ? null : nominal / 100, valorAPagar: pagar === null ? null : pagar / 100, uf: null, local: null, linhaDigitavel: null });
    }
    // O TOTAL do formulário representa apenas os checkboxes selecionados, não o saldo de todas as multas.
    return { fonte: fonteMultasDetranCE, ocorrencias, quantidade, totalAPagarConhecido: valoresConhecidos ? soma / 100 : null };
}

class MultasDetranCE {
    async consultar(entrada: string, renavam: string): Promise<ResultadoMultasDetranCE> {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) || typeof renavam !== 'string' || !/^\d{11}$/.test(renavam)) throw falha('INVALID_INPUT');
        const placa = entrada.trim().replace('-', '').toUpperCase();
        const base = origemConsulta();
        const solicitar = criarSessao(base);
        const form = pagina(await solicitar('veiculos/detalhamento_servico?codigo=0'));
        conferirSessao(await solicitar('veiculos/login', parametrosConsulta(form, base, placa, renavam), true));
        const quantidade = conferirPrincipal(pagina(await solicitar('veiculos/principal')), placa, renavam);
        if (quantidade === 0) return { fonte: fonteMultasDetranCE, ocorrencias: [], quantidade: 0, totalAPagarConhecido: 0 };
        return lerAutos(pagina(await solicitar('veiculos/multas')), quantidade);
    }
}

export const multasDetranCE = new MultasDetranCE();
