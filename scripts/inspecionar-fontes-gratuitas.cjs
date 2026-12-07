const { readFileSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { parseArgs } = require('node:util');
const { setTimeout: aguardar } = require('node:timers/promises');
const axios = require('axios');
const cheerio = require('cheerio');

const ufs = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO BR'.split(' '));
const acessos = new Set(['automatico_sem_credencial', 'captcha', 'login', 'inconclusivo']);
const limiteBytes = 2 * 1024 * 1024;
const prazoMs = 15000;
const ajuda = `Fontes públicas gratuitas — catálogo e descoberta de links

Uso: node scripts/inspecionar-fontes-gratuitas.cjs [opções]

  --uf AL,MG            Filtrar UFs; BR seleciona fontes nacionais
  --id identificador    Filtrar IDs, separados por vírgula
  --verificar           Fazer GET das páginas com acesso automático no catálogo
  --arquivo CAMINHO     Catálogo JSON alternativo
  --help                Mostrar esta ajuda

Sem --verificar, apenas lista o catálogo, sem rede. Saída JSON em stdout.
Inspeção sequencial, intervalo de 1 s, prazo de 15 s e até 2 MiB de texto lido por resposta.
Não envia formulários, placa, Renavam, token ou chave de serviço.
Não segue links de PDF. Respostas não textuais são encerradas pelos cabeçalhos;
bytes em trânsito podem chegar. Não salva PDFs, não resolve CAPTCHA e não altera o catálogo.
Links de documento sem extensão são candidatos; não há confirmação de conteúdo.
Encontrar uma página ou PDF não valida consulta veicular nem saldo atual.
Saída 0: relatório produzido, inclusive com falhas por fonte; 2: configuração inválida.
`;

function urlPublicavel(valor) {
    const url = new URL(valor);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('URL HTTP(S) inválida no catálogo.');
    return url;
}

function carregarFontes(arquivo) {
    const catalogo = JSON.parse(readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, ''));
    if (catalogo.versao !== 1 || !Array.isArray(catalogo.fontes) || !catalogo.fontes.length) throw new Error('Catálogo inválido: informe versão 1 e fontes.');
    const ids = new Set();
    for (const fonte of catalogo.fontes) {
        if (!fonte || typeof fonte.id !== 'string' || !/^[a-z0-9-]+$/.test(fonte.id) || ids.has(fonte.id)
            || !ufs.has(fonte.uf) || typeof fonte.orgao !== 'string' || !acessos.has(fonte.acesso)) throw new Error('Fonte inválida ou ID duplicado no catálogo.');
        urlPublicavel(fonte.url);
        ids.add(fonte.id);
    }
    return catalogo.fontes;
}

function selecionar(fontes, valores) {
    const filtroUf = valores.uf?.toUpperCase().split(',').map(uf => uf.trim());
    const filtroId = valores.id?.split(',').map(id => id.trim());
    if (filtroUf?.some(uf => !ufs.has(uf))) throw new Error('UF desconhecida.');
    if (filtroId?.some(id => !fontes.some(fonte => fonte.id === id))) throw new Error('ID desconhecido.');
    const selecionadas = fontes.filter(fonte => (!filtroUf || filtroUf.includes(fonte.uf)) && (!filtroId || filtroId.includes(fonte.id)));
    if (!selecionadas.length) throw new Error('Nenhuma fonte corresponde aos filtros.');
    return selecionadas;
}

function descobrirDocumentos($, origem) {
    const pdfs = new Map();
    const candidatos = new Map();
    $('a[href]').each((_indice, elemento) => {
        try {
            const url = urlPublicavel(new URL($(elemento).attr('href'), origem).href);
            url.hash = '';
            const titulo = $(elemento).text().replace(/\s+/g, ' ').trim().slice(0, 300);
            const indicaDocumento = $(elemento).attr('download') !== undefined || /\b(?:download|baixar|visualizar)\b/i.test(titulo)
                || /\/(?:download|baixar|visualizar)(?:\/|$)/i.test(url.pathname) || url.searchParams.has('download');
            const destino = /\.pdf$/i.test(url.pathname) ? pdfs : indicaDocumento ? candidatos : null;
            if (destino && !destino.has(url.href)) destino.set(url.href, { url: url.href, titulo });
        } catch { /* Links de navegação que não são HTTP(S) não são documentos coletáveis. */ }
    });
    return { linksPdf: [...pdfs.values()], linksDocumentosCandidatos: [...candidatos.values()] };
}

function respostaInvalida(mensagem) {
    return Object.assign(new Error(mensagem), { code: 'ERR_BAD_RESPONSE' });
}

async function lerTextoLimitado(fluxo, tamanhoDeclarado) {
    if (Number(tamanhoDeclarado) > limiteBytes) throw respostaInvalida('Resposta excede o limite de tamanho.');
    const partes = [];
    let bytes = 0;
    for await (const parte of fluxo) {
        bytes += parte.length;
        if (bytes > limiteBytes) throw respostaInvalida('Resposta excede o limite de tamanho.');
        partes.push(parte);
    }
    return Buffer.concat(partes, bytes);
}

async function inspecionar(fonte) {
    const resultado = { id: fonte.id, uf: fonte.uf, url: fonte.url, consultaVeicularValidada: false };
    if (fonte.acesso !== 'automatico_sem_credencial') return { ...resultado, status: 'acesso_nao_automatico' };
    if (/\.pdf$/i.test(new URL(fonte.url).pathname)) return { ...resultado, status: 'documento_direto_nao_baixado' };
    let fluxo;
    let documentoRedirecionado = false;
    try {
        const resposta = await axios.get(fonte.url, {
            timeout: prazoMs, signal: AbortSignal.timeout(prazoMs),
            maxRedirects: 3, responseType: 'stream', validateStatus: () => true,
            headers: { 'User-Agent': 'api-multas/0.0.1 (catalogo comunitario de fontes publicas)', Accept: 'text/html,application/json' },
            beforeRedirect: opcoes => {
                if (!['http:', 'https:'].includes(opcoes.protocol) || opcoes.auth) throw new Error('Redirecionamento inválido.');
                if (/\.pdf$/i.test(new URL(opcoes.path, 'http://redirecionamento.local').pathname)) {
                    documentoRedirecionado = true;
                    throw new Error('Redirecionamento para PDF não será seguido.');
                }
            },
        });
        fluxo = resposta.data;
        const base = { ...resultado, httpStatus: resposta.status };
        if (resposta.status !== 200) return { ...base, status: 'erro_http' };
        const tipo = String(resposta.headers['content-type'] || '');
        if (!/html|json|text\//i.test(tipo)) return { ...base, status: 'conteudo_nao_interpretado', contentType: tipo };
        const corpo = await lerTextoLimitado(fluxo, resposta.headers['content-length']);
        const texto = corpo.toString('utf8');
        if (/json/i.test(tipo)) {
            try { JSON.parse(texto); } catch { throw respostaInvalida('Corpo JSON inválido.'); }
            return { ...base, status: 'json_acessivel', bytes: corpo.length };
        }
        const $ = cheerio.load(texto);
        const origem = resposta.request?.res?.responseUrl || fonte.url;
        const documentos = descobrirDocumentos($, origem);
        const desafio = $('.g-recaptcha,.h-captcha,.cf-turnstile,iframe[src*="captcha"],input[name="captcha"],#challenge-form').length > 0
            || /confirme que.{0,20}humano|verifique que.{0,20}humano/i.test($.text());
        const autenticacao = $('input[type="password"]').length > 0 || new URL(origem).hostname === 'sso.acesso.gov.br';
        // Um CAPTCHA na busca pode coexistir com links públicos. A inspeção só lê os links.
        const status = documentos.linksPdf.length || documentos.linksDocumentosCandidatos.length ? 'links_encontrados' : desafio ? 'desafio_observado' : autenticacao ? 'autenticacao_observada' : 'pagina_acessivel';
        return { ...base, status, ...documentos, desafioPresente: desafio, autenticacaoPresente: autenticacao };
    } catch (erro) {
        if (documentoRedirecionado) return { ...resultado, status: 'documento_redirecionado_nao_baixado' };
        return { ...resultado, status: 'falha_de_acesso', codigo: erro.code || 'RESPONSE_ERROR' };
    } finally {
        fluxo?.destroy();
    }
}

async function executar() {
    const { values } = parseArgs({ options: { uf: { type: 'string' }, id: { type: 'string' }, arquivo: { type: 'string' }, verificar: { type: 'boolean' }, help: { type: 'boolean' } } });
    if (values.help) { process.stdout.write(ajuda); return; }
    const arquivo = resolve(values.arquivo || join(__dirname, 'dados/fontes-gratuitas.json'));
    const fontes = selecionar(carregarFontes(arquivo), values);
    if (!values.verificar) { process.stdout.write(JSON.stringify({ modo: 'catalogo', fontes }, null, 2) + '\n'); return; }
    const resultados = [];
    for (const fonte of fontes) {
        if (resultados.length) await aguardar(1000);
        resultados.push(await inspecionar(fonte));
    }
    process.stdout.write(JSON.stringify({ modo: 'inspecao', consultadoEm: new Date().toISOString(), resultados }, null, 2) + '\n');
}

executar().catch(erro => { process.stderr.write(erro.message + '\n'); process.exitCode = 2; });
