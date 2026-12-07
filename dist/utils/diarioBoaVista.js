"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.diarioBoaVista = exports.descreverErroDiarioBoaVista = void 0;
const axios_1 = __importDefault(require("axios"));
const worker_threads_1 = require("worker_threads");
const url_1 = require("url");
const periodoDiarioMG_1 = require("./periodoDiarioMG");
const respostaDebitosMG_1 = require("./respostaDebitosMG");
const limiteNavegadores_1 = require("./limiteNavegadores");
const enderecoOficial = 'https://publicacoes.boavista.rr.gov.br/';
const caminhoBusca = '/api/v1/diarios';
const prazoTotal = 45000;
const maximoBytesJson = 2 * 1024 * 1024;
const maximoBytesPdf = 20 * 1024 * 1024;
const maximoBytesTotal = 40 * 1024 * 1024;
const maximoPdfs = 3;
const maximoPaginasBusca = 20;
const fonte = 'DOM-BOA-VISTA';
const orgao = 'PREFEITURA MUNICIPAL DE BOA VISTA - RR';
const limitadorPdfs = (0, limiteNavegadores_1.criarLimitadorNavegadores)(2);
class FalhaDiarioBoaVista extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function falha(tipo) {
    const mensagens = {
        INVALID_INPUT: 'Informe placa válida e período real em ordem cronológica.',
        INVALID_RESPONSE: 'O Diário de Boa Vista não apresentou uma busca completa ou um edital reconhecido.',
        UNAVAILABLE: 'Não foi possível consultar as publicações do Diário de Boa Vista.',
        TIMEOUT: 'A consulta ao Diário de Boa Vista excedeu o prazo.',
        LIMIT_EXCEEDED: 'As publicações de Boa Vista excedem os limites de leitura; reduza o período da consulta.',
    };
    return new FalhaDiarioBoaVista(`DOM_BOA_VISTA_${tipo}`, mensagens[tipo], tipo === 'TIMEOUT' ? 504 : tipo === 'INVALID_INPUT' ? 400 : 502);
}
function descreverErroDiarioBoaVista(erro) {
    const descricao = erro instanceof FalhaDiarioBoaVista ? erro : falha('UNAVAILABLE');
    return { status: descricao.status, code: descricao.code, message: descricao.message };
}
exports.descreverErroDiarioBoaVista = descreverErroDiarioBoaVista;
function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
}
function objeto(valor) {
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor);
}
function dataPublicacao(texto) {
    if (typeof texto !== 'string')
        throw falha('INVALID_RESPONSE');
    const meses = ['JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
    const partes = /(?:^|, )(\d{1,2}) DE ([A-Z]+) DE (\d{4})$/.exec(normalizar(texto));
    const mes = partes ? meses.indexOf(partes[2]) + 1 : 0;
    const data = partes && mes ? `${partes[3]}-${String(mes).padStart(2, '0')}-${partes[1].padStart(2, '0')}` : '';
    if (!(0, periodoDiarioMG_1.dataValida)(data))
        throw falha('INVALID_RESPONSE');
    return data;
}
function origemConsulta() {
    let base;
    try {
        base = new URL(process.env.DIARIO_BOA_VISTA_URL || enderecoOficial);
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    const local = base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
    if ((!local && base.origin !== new URL(enderecoOficial).origin) || base.pathname !== '/' || base.username || base.password || base.search || base.hash)
        throw falha('INVALID_RESPONSE');
    return base;
}
async function ler(url, tipo, sinal, maximoBytes) {
    try {
        const resposta = await axios_1.default.get(url.href, { signal: sinal, timeout: prazoTotal, maxRedirects: 0,
            maxContentLength: maximoBytes, responseType: 'arraybuffer', validateStatus: () => true,
            headers: { Accept: tipo === 'json' ? 'application/json' : 'application/pdf' } });
        if (resposta.status !== 200)
            throw falha('UNAVAILABLE');
        const esperado = tipo === 'json' ? /^application\/json\b/i : /^application\/pdf\b/i;
        if (!esperado.test(String(resposta.headers['content-type'] || '')))
            throw falha('INVALID_RESPONSE');
        const dados = Buffer.from(resposta.data);
        if (dados.length > maximoBytes)
            throw falha('LIMIT_EXCEEDED');
        if (tipo === 'pdf' && dados.subarray(0, 5).toString('ascii') !== '%PDF-')
            throw falha('INVALID_RESPONSE');
        return dados;
    }
    catch (erro) {
        if (sinal.aborted || axios_1.default.isAxiosError(erro) && ['ETIMEDOUT', 'ECONNABORTED'].includes(erro.code || ''))
            throw falha('TIMEOUT');
        if (axios_1.default.isAxiosError(erro) && /maxContentLength/.test(erro.message))
            throw falha('LIMIT_EXCEEDED');
        throw erro instanceof FalhaDiarioBoaVista ? erro : falha('UNAVAILABLE');
    }
}
function conferirLink(valor, pagina, base) {
    if (pagina === null) {
        if (valor !== null)
            throw falha('INVALID_RESPONSE');
        return;
    }
    let url;
    try {
        if (typeof valor !== 'string')
            throw new Error();
        url = new URL(valor);
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    // A API anuncia HTTP nos links mesmo sob HTTPS; esses links são conferidos, nunca seguidos.
    const origem = base.origin === new URL(enderecoOficial).origin ? ['http://publicacoes.boavista.rr.gov.br', base.origin] : [base.origin];
    if (!origem.includes(url.origin) || url.username || url.password || url.pathname !== caminhoBusca || url.hash ||
        url.search !== `?page=${pagina}`)
        throw falha('INVALID_RESPONSE');
}
function lerPagina(dados, pagina, base, anterior) {
    let resultado;
    try {
        resultado = JSON.parse(dados.toString('utf8'));
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    if (!objeto(resultado) || !Array.isArray(resultado.data) || !objeto(resultado.meta) || !objeto(resultado.links))
        throw falha('INVALID_RESPONSE');
    const { meta, links, data } = resultado;
    if (![meta.current_page, meta.last_page, meta.per_page, meta.total].every(Number.isSafeInteger) || meta.current_page !== pagina ||
        meta.total < 0 || meta.per_page < 1 || meta.per_page > 100 || meta.last_page !== Math.max(1, Math.ceil(meta.total / meta.per_page)))
        throw falha('INVALID_RESPONSE');
    if (meta.last_page > maximoPaginasBusca)
        throw falha('LIMIT_EXCEEDED');
    const esperados = Math.min(meta.per_page, Math.max(0, meta.total - (pagina - 1) * meta.per_page));
    if (data.length !== esperados || meta.from !== (esperados ? (pagina - 1) * meta.per_page + 1 : null) ||
        meta.to !== (esperados ? (pagina - 1) * meta.per_page + esperados : null) || pagina > meta.last_page ||
        anterior && (meta.total !== anterior.total || meta.per_page !== anterior.porPagina || meta.last_page !== anterior.paginas))
        throw falha('INVALID_RESPONSE');
    conferirLink(links.first, 1, base);
    conferirLink(links.last, meta.last_page, base);
    conferirLink(links.prev, pagina > 1 ? pagina - 1 : null, base);
    conferirLink(links.next, pagina < meta.last_page ? pagina + 1 : null, base);
    if (typeof meta.path !== 'string')
        throw falha('INVALID_RESPONSE');
    conferirLink(`${meta.path}?page=1`, 1, base);
    return { itens: data, total: meta.total, porPagina: meta.per_page, paginas: meta.last_page };
}
function lerEdicao(item, placa, base) {
    if (!objeto(item) || typeof item.edicao !== 'string' || !/^\d{1,8}$/.test(item.edicao) ||
        !objeto(item.media) || item.media.mime !== 'application/pdf' || typeof item.media.url !== 'string' ||
        !Array.isArray(item.highlighted) || !item.highlighted.some((h) => objeto(h) && typeof h.text === 'string' &&
        new RegExp(`\\b${placa}\\b`, 'i').test(h.text.replace(/<[^>]*>/g, ''))))
        throw falha('INVALID_RESPONSE');
    let url;
    try {
        url = new URL(item.media.url, base);
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    if (url.origin !== base.origin || url.username || url.password || url.search || url.hash ||
        !/^\/storage\/\d+\/[a-f0-9]{24,64}\.pdf$/.test(url.pathname))
        throw falha('INVALID_RESPONSE');
    return { numero: item.edicao, publicacao: dataPublicacao(item.data), url };
}
async function linhasPdf(pdf, sinal) {
    if (sinal.aborted)
        throw falha('TIMEOUT');
    const worker = new worker_threads_1.Worker(`
        const { parentPort, workerData } = require('node:worker_threads');
        (async () => {
            const { getDocument } = await import(workerData.modulo);
            const tarefa = getDocument({ data: new Uint8Array(workerData.pdf), isEvalSupported: false, useSystemFonts: true, verbosity: 0 });
            try {
                const documento = await tarefa.promise;
                if (documento.numPages > 600) return parentPort.postMessage({ limite: true });
                const paginas = [];
                let caracteres = 0;
                for (let numero = 1; numero <= documento.numPages; numero++) {
                    const pagina = await documento.getPage(numero);
                    const conteudo = await pagina.getTextContent();
                    const linhas = new Map();
                    for (const item of conteudo.items) {
                        if (!item.str) continue;
                        const y = Math.round(item.transform[5]);
                        if (!linhas.has(y)) linhas.set(y, []);
                        linhas.get(y).push(item);
                    }
                    const textos = [...linhas.entries()].sort((a, b) => b[0] - a[0]).map(([y, itens]) =>
                        itens.sort((a, b) => a.transform[4] - b.transform[4]).map(item => item.str).join(' '));
                    caracteres += textos.join('').length;
                    if (caracteres > 8000000) return parentPort.postMessage({ limite: true });
                    paginas.push(textos);
                    pagina.cleanup();
                }
                parentPort.postMessage({ paginas });
            } finally { await tarefa.destroy(); }
        })().catch(() => parentPort.postMessage({ falha: true }));
    `, { eval: true, workerData: { pdf, modulo: (0, url_1.pathToFileURL)(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    try {
        return await new Promise((resolve, reject) => {
            const abortar = () => reject(falha('TIMEOUT'));
            const limpar = () => sinal.removeEventListener('abort', abortar);
            sinal.addEventListener('abort', abortar, { once: true });
            worker.once('message', mensagem => {
                limpar();
                if (mensagem.limite)
                    reject(falha('LIMIT_EXCEEDED'));
                else if (!Array.isArray(mensagem.paginas))
                    reject(falha('INVALID_RESPONSE'));
                else
                    resolve(mensagem.paginas);
            });
            worker.once('error', () => { limpar(); reject(falha('INVALID_RESPONSE')); });
            worker.once('exit', () => { limpar(); reject(falha('INVALID_RESPONSE')); });
            if (sinal.aborted)
                abortar();
        });
    }
    finally {
        await worker.terminate();
    }
}
function lerAutos(paginas, placa, edicao) {
    const ocorrencias = [];
    const mencao = new RegExp(`\\b${placa}\\b`);
    const coluna = 'NUMERO DE ORDEM PLACA NUMERO DO AUTO DATA DE COMETIMENTO INFRACAO (CODIGO - DESDOBRAMENTO)';
    let abertura = -1;
    let autoria = false;
    let tabela = false;
    for (const pagina of paginas) {
        const linhas = pagina.map(normalizar);
        const titulo = linhas.find(linha => linha.startsWith('DIARIO OFICIAL DO MUNICIPIO DE BOA VISTA - N'));
        const tituloPartes = titulo && / - N[º°O]?\s*(\d+)\s+(\d{1,2} DE [A-Z]+ DE \d{4})$/.exec(titulo);
        if (!tituloPartes || tituloPartes[1] !== edicao.numero || dataPublicacao(tituloPartes[2]) !== edicao.publicacao)
            throw falha('INVALID_RESPONSE');
        for (const linha of linhas) {
            if (linha === titulo || /^\d{1,3}$/.test(linha))
                continue;
            if (/^EDITAL DE NOTIFICACAO DE AUTUACAO POR INFRACAO DE TRANSITO N/.test(linha)) {
                abertura = 0;
                autoria = false;
                tabela = false;
            }
            if (abertura >= 0) {
                abertura++;
                if (linha.includes('TRANSITO DO(A) PREFEITURA MUNICIPAL DE BOA VISTA - RR'))
                    autoria = true;
                if (linha === coluna && autoria && abertura <= 30) {
                    tabela = true;
                    abertura = -1;
                    continue;
                }
                if (abertura > 30)
                    abertura = -1;
            }
            if (tabela && linha === coluna)
                continue;
            const registro = /^(\d+) ([A-Z]{3}\d[A-Z\d]\d{2}) ([A-Z]\d{9}) (\d{2}\/\d{2}\/\d{4}) (\d{4}) - (\d)$/.exec(linha);
            if (tabela && registro) {
                // O edital observado salta de 5598 para 5999; a identidade vem das colunas, não dessa numeração editorial.
                if (!Number.isSafeInteger(Number(registro[1])) || Number(registro[1]) < 1)
                    throw falha('INVALID_RESPONSE');
                if (registro[2] !== placa)
                    continue;
                const data = (0, respostaDebitosMG_1.dataInformada)(registro[4]);
                if (!data || data > edicao.publicacao)
                    throw falha('INVALID_RESPONSE');
                ocorrencias.push({ fonte, identificador: registro[3], dataHoraMulta: data, dataVencimento: null,
                    descricao: `Autuação por edital. Enquadramento: ${registro[5]}-${registro[6]}`, linhaDigitavel: null,
                    local: null, uf: 'RR', valor: null, valorAPagar: null, orgaoAutuador: orgao });
            }
            else {
                if (mencao.test(linha))
                    throw falha('INVALID_RESPONSE');
                if (tabela)
                    tabela = false;
            }
        }
    }
    if (!ocorrencias.length)
        throw falha('INVALID_RESPONSE');
    return ocorrencias;
}
async function dentroDoPrazo(operacao, sinal) {
    return new Promise((resolve, reject) => {
        const abortar = () => reject(falha('TIMEOUT'));
        sinal.addEventListener('abort', abortar, { once: true });
        operacao.then(resolve, reject).finally(() => sinal.removeEventListener('abort', abortar));
        if (sinal.aborted)
            abortar();
    });
}
class DiarioBoaVista {
    async consultar(entrada, dataInicial, dataFinal) {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) ||
            !(0, periodoDiarioMG_1.dataValida)(dataInicial) || !(0, periodoDiarioMG_1.dataValida)(dataFinal) || dataInicial > dataFinal)
            throw falha('INVALID_INPUT');
        const placa = entrada.trim().toUpperCase().replace('-', '');
        const base = origemConsulta();
        const sinal = AbortSignal.timeout(prazoTotal);
        let estado;
        const vistas = new Set();
        const editais = [];
        for (let numero = 1; numero <= ((estado === null || estado === void 0 ? void 0 : estado.paginas) || 1); numero++) {
            const url = new URL(caminhoBusca, base);
            url.search = new URLSearchParams({ page: String(numero), q: placa }).toString();
            const pagina = lerPagina(await ler(url, 'json', sinal, maximoBytesJson), numero, base, estado);
            estado = pagina;
            for (const item of pagina.itens) {
                const edicao = lerEdicao(item, placa, base);
                if (vistas.has(edicao.numero) || vistas.has(edicao.url.href))
                    throw falha('INVALID_RESPONSE');
                vistas.add(edicao.numero);
                vistas.add(edicao.url.href);
                if (edicao.publicacao < dataInicial || edicao.publicacao > dataFinal)
                    continue;
                editais.push(edicao);
                if (editais.length > maximoPdfs)
                    throw falha('LIMIT_EXCEEDED');
            }
        }
        const autos = new Map();
        let bytes = 0;
        for (const edicao of editais) {
            const ocorrencias = await dentroDoPrazo(limitadorPdfs.executar(async () => {
                if (sinal.aborted)
                    throw falha('TIMEOUT');
                const pdf = await ler(edicao.url, 'pdf', sinal, Math.min(maximoBytesPdf, maximoBytesTotal - bytes));
                bytes += pdf.length;
                return lerAutos(await linhasPdf(pdf, sinal), placa, edicao);
            }), sinal);
            for (const ocorrencia of ocorrencias) {
                const chave = `${ocorrencia.orgaoAutuador}:${ocorrencia.identificador}`;
                const anterior = autos.get(chave);
                if (anterior && JSON.stringify(anterior) !== JSON.stringify(ocorrencia))
                    throw falha('INVALID_RESPONSE');
                autos.set(chave, ocorrencia);
            }
        }
        if (sinal.aborted)
            throw falha('TIMEOUT');
        return { fonte, ocorrencias: [...autos.values()], quantidade: autos.size, totalAPagarConhecido: null };
    }
}
exports.diarioBoaVista = new DiarioBoaVista();
