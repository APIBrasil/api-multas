"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.editaisDerPE = exports.descreverErroEditaisDerPE = void 0;
const axios_1 = __importDefault(require("axios"));
const cheerio_1 = require("cheerio");
const worker_threads_1 = require("worker_threads");
const url_1 = require("url");
const periodoDiarioMG_1 = require("./periodoDiarioMG");
const respostaDebitosMG_1 = require("./respostaDebitosMG");
const limiteNavegadores_1 = require("./limiteNavegadores");
const enderecoOficial = 'https://www.der.pe.gov.br/';
const prazoTotal = 45000;
const maximoBytesPagina = 1024 * 1024;
const maximoBytesPdf = 20 * 1024 * 1024;
const maximoBytesTotal = 40 * 1024 * 1024;
const maximoPdfs = 3;
const fonte = 'DER-PE-EDITAIS';
const limitadorPdfs = (0, limiteNavegadores_1.criarLimitadorNavegadores)(2);
const ufs = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' '));
class FalhaEditaisDerPE extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function falha(tipo) {
    const mensagens = {
        INVALID_INPUT: 'Informe placa válida e período real em ordem cronológica.',
        INVALID_RESPONSE: 'Os editais do DER-PE não apresentaram um resultado completo e reconhecido.',
        UNAVAILABLE: 'Não foi possível consultar os editais públicos do DER-PE.',
        TIMEOUT: 'A consulta aos editais do DER-PE excedeu o prazo.',
        LIMIT_EXCEEDED: 'Os editais do DER-PE excedem os limites de leitura; reduza o período da consulta.',
        OUT_OF_COVERAGE: 'O período solicitado inclui anos sem catálogo público confirmado no DER-PE.',
        AUTH_REQUIRED: 'O acervo do DER-PE exigiu autenticação adicional.',
        CAPTCHA_REQUIRED: 'O acervo do DER-PE exigiu um desafio humano.',
    };
    return new FalhaEditaisDerPE(`DER_PE_EDITAIS_${tipo}`, mensagens[tipo], tipo === 'TIMEOUT' ? 504 : tipo === 'INVALID_INPUT' ? 400 : 502);
}
function descreverErroEditaisDerPE(erro) {
    const descricao = erro instanceof FalhaEditaisDerPE ? erro : falha('UNAVAILABLE');
    return { status: descricao.status, code: descricao.code, message: descricao.message };
}
exports.descreverErroEditaisDerPE = descreverErroEditaisDerPE;
function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
function raiz(fase) { return `/transito-menu/notificacao-de-${fase}`; }
function origemConsulta() {
    let url;
    try {
        url = new URL(process.env.DER_PE_EDITAIS_URL || enderecoOficial);
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if ((!local && url.origin !== new URL(enderecoOficial).origin) || url.pathname !== '/' || url.username || url.password || url.search || url.hash)
        throw falha('INVALID_RESPONSE');
    return url;
}
function urlPermitida(valor, base, caminho) {
    let url;
    try {
        url = new URL(valor, base);
        if (url.origin !== base.origin || url.username || url.password || url.search || url.hash || !caminho.test(decodeURIComponent(url.pathname)))
            throw new Error();
    }
    catch (_a) {
        throw falha('INVALID_RESPONSE');
    }
    return url;
}
function paginaReconhecida(html) {
    const $ = (0, cheerio_1.load)(html);
    if ($('.g-recaptcha,.h-captcha,.cf-turnstile,#challenge-form,script[src*="captcha"],script[src*="turnstile"]').length)
        throw falha('CAPTCHA_REQUIRED');
    if ($('input[type="password"],form[action*="acesso.gov.br"]').length)
        throw falha('AUTH_REQUIRED');
    if ($('.pagination a[href],.pagenav a[href],a[rel="next"]').length)
        throw falha('INVALID_RESPONSE');
    return $;
}
function lerAnos(html, fase, base) {
    const $ = paginaReconhecida(html);
    const catalogo = $('#category-grid');
    const links = catalogo.find('.content h4 a[href]');
    if (catalogo.length !== 1 || !links.length || links.length > 100 || !normalizar($('title').text()).includes(`notificacao de ${fase}`))
        throw falha('INVALID_RESPONSE');
    const anos = new Map();
    links.each((_n, elemento) => {
        const texto = $(elemento).text().trim();
        if (!/^20\d{2}$/.test(texto))
            throw falha('INVALID_RESPONSE');
        const url = urlPermitida($(elemento).attr('href'), base, new RegExp(`^${raiz(fase)}/\\d+-${texto}(?:-\\d+)?$`));
        const ano = Number(texto);
        if (anos.has(ano) && anos.get(ano).href !== url.href)
            throw falha('INVALID_RESPONSE');
        anos.set(ano, url);
    });
    return anos;
}
function lerCatalogo(html, fase, ano, base) {
    const $ = paginaReconhecida(html);
    const artigo = $('.item-page');
    const corpo = artigo.find('[itemprop="articleBody"]');
    const categoria = artigo.find('.categories a[href]');
    if (artigo.length !== 1 || corpo.length !== 1 || artigo.find('h2[itemprop="headline"]').text().trim() !== String(ano) ||
        categoria.length !== 1 || new URL(categoria.attr('href'), base).pathname !== raiz(fase))
        throw falha('INVALID_RESPONSE');
    const links = corpo.find('a[href]');
    if (!links.length || links.length > 2000)
        throw falha('INVALID_RESPONSE');
    const editais = new Map();
    links.each((_n, elemento) => {
        const rotulo = $(elemento).text().replace(/\s+/g, ' ').trim();
        if (normalizar(rotulo) === `notificacao de ${fase}`) {
            urlPermitida($(elemento).attr('href'), base, new RegExp(`^${raiz(fase)}$`));
            return;
        }
        const datas = [...rotulo.matchAll(/\b(\d{2})[./](\d{2})[./](\d{4})\b/g)];
        const publicacao = datas.length === 1 ? (0, respostaDebitosMG_1.dataInformada)(`${datas[0][1]}/${datas[0][2]}/${datas[0][3]}`) : null;
        if (!/edital/i.test(rotulo) || !publicacao || Number(publicacao.slice(0, 4)) !== ano)
            throw falha('INVALID_RESPONSE');
        // O índice oficial tem números de âncora diferentes do arquivo e até um nome contendo [DATA].
        const url = urlPermitida($(elemento).attr('href'), base, new RegExp(`^/images/transito/notificacao_de_${fase}/${ano}/[^/]+\\.pdf$`, 'i'));
        const anterior = editais.get(url.href);
        if (anterior && anterior.publicacao !== publicacao)
            throw falha('INVALID_RESPONSE');
        editais.set(url.href, { url, publicacao, fase });
    });
    const semLinks = corpo.clone();
    semLinks.find('a[href]').remove();
    if (/\b\d{2}[./]\d{2}[./]\d{4}\b/.test(semLinks.text()))
        throw falha('INVALID_RESPONSE');
    if (!editais.size)
        throw falha('INVALID_RESPONSE');
    return [...editais.values()];
}
async function baixar(url, tipo, maximoBytes, sinal) {
    if (sinal.aborted)
        throw falha('TIMEOUT');
    try {
        const resposta = await axios_1.default.get(url.href, {
            headers: { Accept: tipo === 'pdf' ? 'application/pdf' : 'text/html' }, signal: sinal, timeout: 0,
            maxRedirects: 0, maxContentLength: maximoBytes, responseType: 'arraybuffer', validateStatus: () => true,
        });
        if (resposta.status !== 200)
            throw falha('UNAVAILABLE');
        const esperado = tipo === 'pdf' ? /^application\/pdf\b/i : /^text\/html\b/i;
        if (!esperado.test(String(resposta.headers['content-type'] || '')))
            throw falha('INVALID_RESPONSE');
        const bytes = Buffer.from(resposta.data);
        if (bytes.length > maximoBytes)
            throw falha('LIMIT_EXCEEDED');
        if (tipo === 'pdf' && bytes.subarray(0, 5).toString('ascii') !== '%PDF-')
            throw falha('INVALID_RESPONSE');
        return bytes;
    }
    catch (erro) {
        if (sinal.aborted || axios_1.default.isAxiosError(erro) && ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(erro.code || ''))
            throw falha('TIMEOUT');
        if (axios_1.default.isAxiosError(erro) && /maxContentLength/.test(erro.message))
            throw falha('LIMIT_EXCEEDED');
        throw erro instanceof FalhaEditaisDerPE ? erro : falha('UNAVAILABLE');
    }
}
async function paginasPdf(pdf, sinal) {
    if (sinal.aborted)
        throw falha('TIMEOUT');
    // O worker preserva a ordem visual e permite interromper PDF externo que consuma CPU excessiva.
    const worker = new worker_threads_1.Worker(`
        const { parentPort, workerData } = require('node:worker_threads');
        (async () => {
            const { getDocument } = await import(workerData.modulo);
            const tarefa = getDocument({ data: new Uint8Array(workerData.pdf), isEvalSupported: false, useSystemFonts: true, verbosity: 0 });
            try {
                const documento = await tarefa.promise;
                if (documento.numPages > 600) return parentPort.postMessage({ limite: true });
                const paginas = []; let caracteres = 0;
                for (let n = 1; n <= documento.numPages; n++) {
                    const pagina = await documento.getPage(n);
                    const conteudo = await pagina.getTextContent();
                    const grupos = [];
                    for (const item of conteudo.items) {
                        if (!item.str || !item.str.trim()) continue;
                        caracteres += item.str.length;
                        if (caracteres > 8000000) return parentPort.postMessage({ limite: true });
                        const y = item.transform[5];
                        let linha = grupos.find(grupo => Math.abs(grupo.y - y) <= 1.5);
                        if (!linha) { linha = { y, itens: [] }; grupos.push(linha); }
                        linha.itens.push({ x: item.transform[4], texto: item.str });
                    }
                    paginas.push({ linhas: grupos.sort((a, b) => b.y - a.y).map(grupo => ({ y: grupo.y, texto: grupo.itens.sort((a, b) => a.x - b.x).map(item => item.texto).join(' ') })) });
                    pagina.cleanup();
                }
                parentPort.postMessage({ paginas });
            } finally { await tarefa.destroy(); }
        })().catch(() => parentPort.postMessage({ falha: true }));
    `, { eval: true, workerData: { modulo: (0, url_1.pathToFileURL)(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href, pdf }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    try {
        return await new Promise((resolve, reject) => {
            const abortar = () => reject(falha('TIMEOUT'));
            sinal.addEventListener('abort', abortar, { once: true });
            const limpar = () => sinal.removeEventListener('abort', abortar);
            worker.once('message', mensagem => {
                limpar();
                if (mensagem.limite)
                    reject(falha('LIMIT_EXCEEDED'));
                else if (!Array.isArray(mensagem.paginas) || !mensagem.paginas.length)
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
function corpoPdf(paginas, edital) {
    const partes = [];
    for (let n = 0; n < paginas.length; n++) {
        const linhas = paginas[n].linhas;
        const rodapes = linhas.filter(linha => /^notificacao da (autuacao|penalidade) publicad[oa] em doe /.test(normalizar(linha.texto)));
        const rodape = rodapes.length === 1 && /^notificacao da (autuacao|penalidade) publicad[oa] em doe (\d{2}[./]\d{2}[./]\d{4})(?:\.\s*\d+)?$/.exec(normalizar(rodapes[0].texto));
        if (!rodape || rodape[1] !== edital.fase || (0, respostaDebitosMG_1.dataInformada)(rodape[2].replace(/\./g, '/')) !== edital.publicacao)
            throw falha('INVALID_RESPONSE');
        let corpo = linhas.filter(linha => linha !== rodapes[0] && !/^obs\.: para localizar seu veiculo, pressione a tecla ctrl \+ f,?$|^digite sua placa e aperte enter$/.test(normalizar(linha.texto)));
        if (n === 0) {
            const inicio = corpo.findIndex(linha => /^[A-Z]{3}\d[A-Z\d]\d{2}\/[A-Z]{2},/.test(linha.texto.trim()));
            const cabecalho = normalizar(corpo.slice(0, inicio).map(linha => linha.texto).join(' '));
            if (inicio < 0 || !cabecalho.includes('departamento de estradas de rodagem do estado de pernambuco') ||
                !cabecalho.includes(edital.fase === 'autuacao' ? 'edital de notificacao de autuacao de multa por infracao de transito' : 'edital de notificacao da penalidade de multa por infracao de transito') ||
                !cabecalho.includes('placa/uf, data da infracao, n') || !cabecalho.includes('auto de infracao e codigo da infracao com desdobramento') ||
                !cabecalho.endsWith(edital.fase === 'autuacao' ? '(amparo legal):' : '(amparo legal) e o valor:'))
                throw falha('INVALID_RESPONSE');
            corpo = corpo.slice(inicio);
        }
        if (n === paginas.length - 1) {
            const assinatura = corpo.slice(-2);
            if (assinatura.length !== 2 || normalizar(assinatura[1].texto) !== 'diretor-presidente' ||
                !/^[A-ZÀ-Ý]+(?:\s+[A-ZÀ-Ý]+){1,9}$/.test(assinatura[0].texto.trim()))
                throw falha('INVALID_RESPONSE');
            corpo = corpo.slice(0, -2);
        }
        if (!corpo.length || corpo.some(linha => linha.y <= rodapes[0].y))
            throw falha('INVALID_RESPONSE');
        partes.push(corpo.map(linha => linha.texto).join(' '));
    }
    const texto = partes.join(' ').replace(/\s+/g, ' ').trim();
    if (!texto.endsWith('.'))
        throw falha('INVALID_RESPONSE');
    return texto.slice(0, -1).split(';').map(registro => registro.trim());
}
function lerAutos(paginas, edital, placa) {
    const ocorrencias = [];
    const identidade = new Map();
    for (const registro of corpoPdf(paginas, edital)) {
        const campos = /^([A-Z]{3}\d[A-Z\d]\d{2})\/([A-Z]{2}),\s*(\d{2}\/\d{2}\/\d{4}),\s*([A-Z][A-Z\d]{3,19}),\s*(\d{4})\s*-\s*(\d)\s*\((Art\.\s*[^();]{1,150})\)(?:,\s*R\$\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d{2}))?$/.exec(registro);
        if (!campos || !ufs.has(campos[2]) || (edital.fase === 'penalidade') !== Boolean(campos[8]))
            throw falha('INVALID_RESPONSE');
        const data = (0, respostaDebitosMG_1.dataInformada)(campos[3]);
        const valor = campos[8] ? Number(campos[8].replace(/\./g, '')) * 100 + Number(campos[9]) : null;
        if (!data || data > edital.publicacao || valor !== null && (!Number.isSafeInteger(valor) || valor <= 0))
            throw falha('INVALID_RESPONSE');
        const anterior = identidade.get(campos[4]);
        if (anterior && anterior !== registro)
            throw falha('INVALID_RESPONSE');
        identidade.set(campos[4], registro);
        if (campos[1] !== placa)
            continue;
        ocorrencias.push({ ufVeiculo: campos[2], ocorrencia: { dataHoraMulta: data, dataVencimento: null, descricao: `Enquadramento: ${campos[5]}-${campos[6]} (${campos[7]})`,
                fonte, identificador: campos[4], linhaDigitavel: null, local: null, uf: 'PE', valor: valor === null ? null : valor / 100, valorAPagar: null, orgaoAutuador: null } });
    }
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
class EditaisDerPE {
    /** A consulta é um recorte por publicação; autuação e penalidade não são cobranças independentes. */
    async consultar(entrada, dataInicial, dataFinal) {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim()) ||
            !(0, periodoDiarioMG_1.dataValida)(dataInicial) || !(0, periodoDiarioMG_1.dataValida)(dataFinal) || dataInicial > dataFinal)
            throw falha('INVALID_INPUT');
        const placa = entrada.trim().replace('-', '').toUpperCase();
        const base = origemConsulta();
        const controle = new AbortController();
        const prazo = setTimeout(() => controle.abort(), prazoTotal);
        const sinal = controle.signal;
        try {
            const fases = ['autuacao', 'penalidade'];
            const anosPorFase = await Promise.all(fases.map(async (fase) => lerAnos((await baixar(new URL(raiz(fase), base), 'html', maximoBytesPagina, sinal)).toString('utf8'), fase, base)));
            const editais = [];
            for (let ano = Number(dataInicial.slice(0, 4)); ano <= Number(dataFinal.slice(0, 4)); ano++) {
                if (anosPorFase.some(anos => !anos.has(ano)))
                    throw falha('OUT_OF_COVERAGE');
            }
            for (let f = 0; f < fases.length; f++) {
                for (let ano = Number(dataInicial.slice(0, 4)); ano <= Number(dataFinal.slice(0, 4)); ano++) {
                    const html = (await baixar(anosPorFase[f].get(ano), 'html', maximoBytesPagina, sinal)).toString('utf8');
                    editais.push(...lerCatalogo(html, fases[f], ano, base).filter(edital => edital.publicacao >= dataInicial && edital.publicacao <= dataFinal));
                    if (editais.length > maximoPdfs)
                        throw falha('LIMIT_EXCEEDED');
                }
            }
            const autos = new Map();
            let bytes = 0;
            for (const edital of editais) {
                const leitura = await dentroDoPrazo(limitadorPdfs.executar(async () => {
                    const pdf = await baixar(edital.url, 'pdf', Math.min(maximoBytesPdf, maximoBytesTotal - bytes), sinal);
                    return { paginas: await paginasPdf(pdf, sinal), bytes: pdf.length };
                }), sinal);
                bytes += leitura.bytes;
                for (const auto of lerAutos(leitura.paginas, edital, placa)) {
                    const ocorrencia = auto.ocorrencia;
                    const ait = ocorrencia.identificador;
                    const publicado = autos.get(ait);
                    const anterior = publicado === null || publicado === void 0 ? void 0 : publicado.ocorrencia;
                    if (anterior && (publicado.ufVeiculo !== auto.ufVeiculo || anterior.dataHoraMulta !== ocorrencia.dataHoraMulta || anterior.descricao !== ocorrencia.descricao ||
                        anterior.valor !== null && ocorrencia.valor !== null && anterior.valor !== ocorrencia.valor))
                        throw falha('INVALID_RESPONSE');
                    if (!anterior || anterior.valor === null)
                        autos.set(ait, auto);
                }
            }
            if (sinal.aborted)
                throw falha('TIMEOUT');
            return { fonte, ocorrencias: [...autos.values()].map(auto => auto.ocorrencia), quantidade: autos.size, totalAPagarConhecido: null };
        }
        finally {
            clearTimeout(prazo);
            controle.abort();
        }
    }
}
exports.editaisDerPE = new EditaisDerPE();
