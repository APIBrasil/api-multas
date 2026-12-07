"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.editaisGoinfra = exports.descreverErroEditaisGoinfra = void 0;
const axios_1 = __importDefault(require("axios"));
const cheerio_1 = require("cheerio");
const worker_threads_1 = require("worker_threads");
const url_1 = require("url");
const periodoDiarioMG_1 = require("./periodoDiarioMG");
const respostaDebitosMG_1 = require("./respostaDebitosMG");
const limiteNavegadores_1 = require("./limiteNavegadores");
const serviceUrl = 'https://multas.goinfra.go.gov.br/';
const prazoTotal = 45000;
const maximoBytesPagina = 1024 * 1024;
const maximoBytesPdf = 20 * 1024 * 1024;
const maximoBytesTotal = 40 * 1024 * 1024;
const maximoPdfs = 3;
const fonte = 'GOINFRA-EDITAIS';
const limitadorPdfs = (0, limiteNavegadores_1.criarLimitadorNavegadores)(2);
const leiturasEmAndamento = new Map();
class FalhaEditaisGoinfra extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function invalida() {
    return new FalhaEditaisGoinfra('GOINFRA_EDITAIS_INVALID_RESPONSE', 'Os editais da Goinfra não apresentaram um resultado completo e reconhecido.');
}
function indisponivel() {
    return new FalhaEditaisGoinfra('GOINFRA_EDITAIS_UNAVAILABLE', 'Não foi possível consultar os editais públicos da Goinfra.');
}
function tempoEsgotado() {
    return new FalhaEditaisGoinfra('GOINFRA_EDITAIS_TIMEOUT', 'Os editais da Goinfra excederam o prazo da consulta.', 504);
}
function limite() {
    return new FalhaEditaisGoinfra('GOINFRA_EDITAIS_LIMIT_EXCEEDED', 'Os editais da Goinfra excedem os limites de leitura; reduza o período da consulta.');
}
function descreverErroEditaisGoinfra(erro) {
    const falha = erro instanceof FalhaEditaisGoinfra ? erro : indisponivel();
    return { status: falha.status, code: falha.code, message: falha.message };
}
exports.descreverErroEditaisGoinfra = descreverErroEditaisGoinfra;
function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
function objeto(valor) {
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor);
}
function lerPagina(texto, html) {
    let pagina;
    if (html) {
        const $ = (0, cheerio_1.load)(texto);
        if ($('.cf-turnstile,.g-recaptcha,iframe[src*="captcha"]').length) {
            throw new FalhaEditaisGoinfra('GOINFRA_EDITAIS_CAPTCHA_REQUIRED', 'A consulta da Goinfra passou a exigir resolução manual de CAPTCHA.', 503);
        }
        if ($('input[type="password"]').length) {
            throw new FalhaEditaisGoinfra('GOINFRA_EDITAIS_AUTH_REQUIRED', 'A consulta da Goinfra passou a exigir autenticação.', 503);
        }
        const scripts = $('script[data-page="app"][type="application/json"]');
        if (scripts.length !== 1)
            throw invalida();
        texto = scripts.text();
    }
    try {
        pagina = JSON.parse(texto);
    }
    catch (_a) {
        throw invalida();
    }
    if (!objeto(pagina) || pagina.component !== 'multas/index' || !objeto(pagina.props))
        throw invalida();
    const props = pagina.props;
    if (typeof props.turnstileSiteKey === 'string' && props.turnstileSiteKey.trim()) {
        throw new FalhaEditaisGoinfra('GOINFRA_EDITAIS_CAPTCHA_REQUIRED', 'A consulta da Goinfra passou a exigir resolução manual de CAPTCHA.', 503);
    }
    if (![null, ''].includes(props.turnstileSiteKey) || props.consultaFalha !== null ||
        !objeto(props.errors) || Object.keys(props.errors).length || !Array.isArray(props.editais))
        throw invalida();
    return props;
}
function lerEditais(props, placa, base, inicio, fim) {
    if (!objeto(props.filtros) || props.filtros.placa !== placa || props.filtros.ano !== '' ||
        props.filtros.numeroEdital !== '' || props.filtros.tipoNotificacao !== null)
        throw invalida();
    const vazio = props.mensagem === 'Nenhum edital encontrado com os parâmetros informados.';
    if (props.editais.length === 0) {
        if (!vazio)
            throw invalida();
        return [];
    }
    if (props.mensagem !== null || props.editais.length > 2000)
        throw invalida();
    const editais = new Map();
    for (const item of props.editais) {
        if (!objeto(item) || typeof item.caminho !== 'string' || typeof item.numero_edital !== 'string' ||
            !/^\d+\/\d{4}$/.test(item.numero_edital))
            throw invalida();
        const publicacao = (0, respostaDebitosMG_1.dataInformada)(item.data_publicacao);
        let url;
        try {
            url = new URL(item.caminho, base);
        }
        catch (_a) {
            throw invalida();
        }
        if (!publicacao || url.origin !== base.origin || url.username || url.password || url.search || url.hash ||
            !/^\/arquivos\/edital_detran\/(?:AUTUACAO|PENALIDADE)_\d+\.pdf$/.test(url.pathname))
            throw invalida();
        if (publicacao < inicio || publicacao > fim)
            continue;
        const anterior = editais.get(url.href);
        if (anterior && anterior.publicacao !== publicacao)
            throw invalida();
        editais.set(url.href, { url, publicacao });
    }
    if (editais.size > maximoPdfs)
        throw limite();
    return [...editais.values()];
}
class SessaoPublica {
    constructor(base, sinal) {
        this.base = base;
        this.sinal = sinal;
        this.cookies = new Map();
    }
    async ler(url, tipo, maximoBytes, placa) {
        if (url.origin !== this.base.origin)
            throw invalida();
        const headers = { Accept: tipo === 'pdf' ? 'application/pdf' : 'text/html, application/xhtml+xml' };
        if (this.cookies.size)
            headers.Cookie = [...this.cookies].map(([nome, valor]) => `${nome}=${valor}`).join('; ');
        if (placa) {
            const csrf = this.cookies.get('XSRF-TOKEN');
            if (!csrf)
                throw invalida();
            headers['X-XSRF-TOKEN'] = decodeURIComponent(csrf);
            headers['X-Inertia'] = 'true';
            headers['X-Requested-With'] = 'XMLHttpRequest';
            headers['Content-Type'] = 'application/x-www-form-urlencoded';
            headers.Referer = this.base.href;
        }
        try {
            const resposta = await axios_1.default.request({
                url: url.href, method: placa ? 'POST' : 'GET', data: placa ? new URLSearchParams({ placa }).toString() : undefined,
                headers, signal: this.sinal, timeout: prazoTotal, maxRedirects: 0, maxContentLength: maximoBytes,
                responseType: 'arraybuffer', validateStatus: () => true,
            });
            if (resposta.status !== 200)
                throw indisponivel();
            const esperado = tipo === 'html' ? /^text\/html\b/i : tipo === 'json' ? /^application\/json\b/i : /^application\/pdf\b/i;
            if (!esperado.test(String(resposta.headers['content-type'] || '')))
                throw invalida();
            for (const cookie of resposta.headers['set-cookie'] || []) {
                const par = /^([^=;\s]+)=([^;]*)/.exec(cookie);
                if (par)
                    this.cookies.set(par[1], par[2]);
            }
            const dados = Buffer.from(resposta.data);
            if (dados.length > maximoBytes)
                throw limite();
            if (tipo === 'pdf' && dados.subarray(0, 5).toString('ascii') !== '%PDF-')
                throw invalida();
            return dados;
        }
        catch (erro) {
            if (this.sinal.aborted || axios_1.default.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT'].includes(erro.code || ''))
                throw tempoEsgotado();
            if (axios_1.default.isAxiosError(erro) && /maxContentLength/.test(erro.message))
                throw limite();
            throw erro instanceof FalhaEditaisGoinfra ? erro : indisponivel();
        }
    }
}
async function textoPdf(pdf, sinal) {
    if (sinal.aborted)
        throw tempoEsgotado();
    // PDF é entrada externa: o worker pode ser interrompido mesmo durante trabalho intensivo do parser.
    const worker = new worker_threads_1.Worker(`
        const { parentPort, workerData } = require('node:worker_threads');
        (async () => {
            const { getDocument } = await import(workerData.modulo);
            const tarefa = getDocument({ data: new Uint8Array(workerData.pdf), isEvalSupported: false, useSystemFonts: true, verbosity: 0 });
            try {
                const documento = await tarefa.promise;
                if (documento.numPages > 600) return parentPort.postMessage({ limite: true });
                let texto = '';
                for (let n = 1; n <= documento.numPages; n++) {
                    const pagina = await documento.getPage(n);
                    const conteudo = await pagina.getTextContent();
                    texto += conteudo.items.map(item => item.str || '').join(' ') + '\\n';
                    if (texto.length > 8000000) return parentPort.postMessage({ limite: true });
                    pagina.cleanup();
                }
                parentPort.postMessage({ texto });
            } finally { await tarefa.destroy(); }
        })().catch(() => parentPort.postMessage({ falha: true }));
    `, { eval: true, workerData: { modulo: (0, url_1.pathToFileURL)(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href, pdf }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    try {
        return await new Promise((resolve, reject) => {
            const abortar = () => reject(tempoEsgotado());
            sinal.addEventListener('abort', abortar, { once: true });
            const limpar = () => sinal.removeEventListener('abort', abortar);
            worker.once('message', mensagem => {
                limpar();
                if (mensagem.limite)
                    reject(limite());
                else if (typeof mensagem.texto !== 'string')
                    reject(invalida());
                else
                    resolve(mensagem.texto);
            });
            worker.once('error', () => { limpar(); reject(invalida()); });
            worker.once('exit', () => { limpar(); reject(invalida()); });
            if (sinal.aborted)
                abortar();
        });
    }
    finally {
        await worker.terminate();
    }
}
async function lerPdfCompartilhado(sessao, url, maximoBytes) {
    const sinal = sessao.sinal;
    if (sinal.aborted)
        throw tempoEsgotado();
    let leitura = leiturasEmAndamento.get(url.href);
    if (!leitura) {
        if (leiturasEmAndamento.size >= 100)
            throw limite();
        leitura = limitadorPdfs.executar(async () => {
            if (sinal.aborted)
                throw tempoEsgotado();
            const pdf = await sessao.ler(url, 'pdf', maximoBytes);
            return { texto: await textoPdf(pdf, sinal), bytes: pdf.length };
        }).finally(() => leiturasEmAndamento.delete(url.href));
        leiturasEmAndamento.set(url.href, leitura);
    }
    // O PDF é público e compartilhável; o prazo e o orçamento pertencem a cada consulta.
    return new Promise((resolve, reject) => {
        const abortar = () => reject(tempoEsgotado());
        sinal.addEventListener('abort', abortar, { once: true });
        leitura.then(resultado => {
            if (sinal.aborted)
                reject(tempoEsgotado());
            else if (resultado.bytes > maximoBytes)
                reject(limite());
            else
                resolve(resultado);
        }, reject).finally(() => sinal.removeEventListener('abort', abortar));
        if (sinal.aborted)
            abortar();
    });
}
function lerAutos(texto, placa, publicacao) {
    const normalizado = normalizar(texto);
    if (!normalizado.includes('goinfra') || !normalizado.includes('edital de notificacao') ||
        !normalizado.includes('placa, numero do auto de infracao, data da infracao, codigo da infracao/desdobramento e data de vencimento da notificacao'))
        throw invalida();
    const mencoes = [...texto.matchAll(new RegExp(`\\b${placa}\\b`, 'g'))];
    const linhas = [...texto.matchAll(new RegExp(`\\b${placa}\\s*,\\s*([A-Z][A-Z0-9]{5,19})\\s*,\\s*(\\d{2}/\\d{2}/\\d{4})\\s*,\\s*(\\d{3}/\\d)\\s*,\\s*(\\d{2}/\\d{2}/\\d{4})\\s*\\.`, 'g'))];
    if (!mencoes.length || linhas.length !== mencoes.length)
        throw invalida();
    return linhas.map(linha => {
        const dataInfracao = (0, respostaDebitosMG_1.dataInformada)(linha[2]);
        const dataLimite = (0, respostaDebitosMG_1.dataInformada)(linha[4]);
        if (!dataInfracao || !dataLimite || dataInfracao > publicacao || dataLimite < publicacao)
            throw invalida();
        // O último campo é prazo da notificação; não comprova vencimento de cobrança nem saldo atual.
        return { dataHoraMulta: dataInfracao, dataVencimento: null, descricao: `Enquadramento: ${linha[3]}`,
            fonte, identificador: linha[1], linhaDigitavel: null, local: null, uf: 'GO', valor: null, valorAPagar: null, orgaoAutuador: null };
    });
}
class EditaisGoinfra {
    async consultar(entrada, dataInicial, dataFinal) {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) ||
            !(0, periodoDiarioMG_1.dataValida)(dataInicial) || !(0, periodoDiarioMG_1.dataValida)(dataFinal) || dataInicial > dataFinal)
            throw invalida();
        const placa = entrada.trim().toUpperCase().replace('-', '');
        let base;
        try {
            base = new URL(process.env.GOINFRA_EDITAIS_URL || serviceUrl);
        }
        catch (_a) {
            throw invalida();
        }
        const local = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) && base.protocol === 'http:';
        if ((!local && base.origin !== new URL(serviceUrl).origin) || base.pathname !== '/' || base.username || base.password || base.search || base.hash)
            throw invalida();
        const sinal = AbortSignal.timeout(prazoTotal);
        const sessao = new SessaoPublica(base, sinal);
        lerPagina((await sessao.ler(base, 'html', maximoBytesPagina)).toString('utf8'), true);
        const props = lerPagina((await sessao.ler(new URL('/multas/buscar-edital', base), 'json', maximoBytesPagina, placa)).toString('utf8'), false);
        const editais = lerEditais(props, placa, base, dataInicial, dataFinal);
        const autos = new Map();
        let bytes = 0;
        for (const edital of editais) {
            const pdf = await lerPdfCompartilhado(sessao, edital.url, Math.min(maximoBytesPdf, maximoBytesTotal - bytes));
            bytes += pdf.bytes;
            const ocorrencias = lerAutos(pdf.texto, placa, edital.publicacao);
            for (const ocorrencia of ocorrencias) {
                const ait = ocorrencia.identificador;
                const anterior = autos.get(ait);
                if (anterior && JSON.stringify(anterior) !== JSON.stringify(ocorrencia))
                    throw invalida();
                autos.set(ait, ocorrencia);
            }
        }
        if (sinal.aborted)
            throw tempoEsgotado();
        return { fonte, ocorrencias: [...autos.values()], quantidade: autos.size, totalAPagarConhecido: null };
    }
}
exports.editaisGoinfra = new EditaisGoinfra();
