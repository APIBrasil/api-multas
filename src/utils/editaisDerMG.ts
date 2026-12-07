import { navegadoresPublicos } from './limiteNavegadores';
import puppeteer, { HTTPRequest, Page } from 'puppeteer';
import { load } from 'cheerio';
import { OcorrenciaMulta } from './respostaDebitosMG';

const serviceUrl = 'https://der.mg.gov.br/multas/editais-de-autuacao-penalidade-apos-15-de-junho-de-2021';
const timeout = 12000;
const cobertura = 'Editais públicos de autuação e penalidade do DER-MG a partir de 15 de junho de 2021, pesquisados por placa. As referências informam tipo e quantidade de notificações; não confirmam AIT, dívida pendente, valor ou situação de pagamento.';

type Publicacao = { tipo: string; quantidade: number; url: string };
type Resumo = { publicacoes: Publicacao[]; vazio: boolean };

class PortalError extends Error {
    constructor(readonly code: string, message: string, readonly status = 502) {
        super(message);
    }
}

function changed() {
    return new PortalError('DER_MG_EDITAIS_CHANGED', 'Os editais do DER-MG não apresentaram um resultado completo e reconhecido.');
}

function unavailable() {
    return new PortalError('DER_MG_EDITAIS_UNAVAILABLE', 'Não foi possível concluir a consulta pública aos editais do DER-MG.');
}

export function descreverErroEditaisDerMG(error: unknown): { status: number; code: string; message: string; service_url?: string } {
    const failure = error instanceof PortalError ? error :
        error instanceof Error && error.name === 'TimeoutError'
            ? new PortalError('DER_MG_EDITAIS_TIMEOUT', 'Os editais do DER-MG não concluíram a consulta no tempo esperado.', 504)
            : unavailable();
    return { status: failure.status, code: failure.code, message: failure.message };
}

function normalized(value: string) {
    return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase();
}

function readSummary(html: string, placa: string): Resumo {
    const $ = load(html);
    const tables = $('table').filter((_, table) =>
        $(table).find('th').toArray().map(th => normalized($(th).text())).join('|') === 'tipo de notificacao|quantidade|download');
    if (tables.length !== 1) throw changed();
    const returnedPlate = $('#data_placa').val();
    if (returnedPlate !== undefined && (typeof returnedPlate !== 'string' || returnedPlate.toUpperCase() !== placa)) throw changed();
    if ($('#data_data').val()) throw changed();
    const publicacoes: Publicacao[] = [];
    tables.find('tr').each((_, row) => {
        const cells = $(row).children('td');
        if (!cells.length) return;
        const tipo = cells.eq(0).text().trim();
        const quantidade = cells.eq(1).text().trim();
        if (cells.length !== 3 || !/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(quantidade) ||
            !/^(?:(?:edital|notificacao)(?: de)? )?(?:autuacao|penalidade|advertencia(?: por escrito)?)$/.test(normalized(tipo)) ||
            cells.eq(2).find('.btn-download').length !== 1) throw changed();
        const count = Number(quantidade.replace(/\./g, ''));
        if (!Number.isSafeInteger(count) || count < 1 || publicacoes.some(item => normalized(item.tipo) === normalized(tipo))) throw changed();
        publicacoes.push({ tipo, quantidade: count, url: serviceUrl });
    });
    const vazio = $.root().find('*').contents().toArray().some(node =>
        node.type === 'text' && /^nenhum resultado encontrado[.!]?$/.test(normalized(node.data)));
    if (vazio === Boolean(publicacoes.length)) throw changed();
    return { publicacoes, vazio };
}

async function inspectPage(page: Page, origin: string) {
    if (new URL(page.url()).origin !== origin) throw changed();
    const captcha = await page.$$eval('iframe,[id*="captcha"],[class*="captcha"],input[name*="captcha"]', (elements: any[]) =>
        elements.some(element => element.getClientRects().length > 0 &&
            (element.tagName !== 'IFRAME' || /captcha/i.test((element.src || '') + (element.title || '')))));
    if (captcha) throw new PortalError('DER_MG_EDITAIS_CAPTCHA_REQUIRED', 'Os editais do DER-MG exigem a resolução manual de um captcha.', 503);
    const login = await page.$('input[type="password"]');
    const body = await page.$eval('body', (element: any) => element.innerText as string);
    if (login || /(?:entrar|login|autenticar).{0,40}gov\.br/.test(normalized(body))) {
        throw new PortalError('DER_MG_EDITAIS_LOGIN_REQUIRED', 'Os editais do DER-MG exigem autenticação para continuar.', 503);
    }
}

function isSearch(request: HTTPRequest, origin: string) {
    const url = new URL(request.url());
    return url.origin === origin && url.searchParams.get('option') === 'com_ajax' &&
        url.searchParams.get('module') === 'buscaMultas' && url.searchParams.get('method') === 'pesquisar';
}

class EditaisDerMG {
    async consultar(entrada: string): Promise<{ fonte: string; cobertura: string; publicacoes: Publicacao[]; ocorrencias: OcorrenciaMulta[]; aitsConfirmados: boolean }> {
        if (typeof entrada !== 'string' || !/^[A-Z]{3}-?\d[A-Z\d]\d{2}$/i.test(entrada.trim())) throw changed();
        const placa = entrada.trim().toUpperCase().replace('-', '');
        const url = new URL(process.env.MG_DER_EDITAIS_URL || serviceUrl);
        if (!['http:', 'https:'].includes(url.protocol)) throw changed();
        return navegadoresPublicos.executar(async () => {
            const browser = await puppeteer.launch({ headless: 'new', timeout });
            try {
                const page = await browser.newPage();
                page.setDefaultTimeout(timeout);
                const session = await page.target().createCDPSession();
                await session.send('Page.setDownloadBehavior', { behavior: 'deny' });
                let failure: PortalError | undefined;
                let request: HTTPRequest | undefined;
                let expected: Resumo | undefined;
                let finished = false;
                await page.setRequestInterception(true);
                page.on('request', incoming => {
                    if ((incoming.isNavigationRequest() || ['xhr', 'fetch'].includes(incoming.resourceType())) && new URL(incoming.url()).origin !== url.origin) {
                        if (incoming.isNavigationRequest()) failure = changed();
                        void incoming.abort();
                        return;
                    }
                    if (isSearch(incoming, url.origin)) {
                        const body = new URLSearchParams(incoming.postData());
                        if (request || incoming.method() !== 'POST' || body.get('placa') !== placa || body.get('data') !== '') failure = changed();
                        request = incoming;
                    }
                    void incoming.continue();
                });
                page.on('requestfailed', incoming => { if (incoming === request) failure = unavailable(); });
                page.on('response', async response => {
                    if (response.request() !== request) return;
                    try {
                        if (!response.ok()) throw unavailable();
                        let html = await response.text();
                        if (html.trim().startsWith('"')) {
                            const decoded: unknown = JSON.parse(html);
                            if (typeof decoded !== 'string') throw changed();
                            html = decoded;
                        }
                        expected = readSummary(html, placa);
                    } catch (error) {
                        failure = error instanceof PortalError ? error : unavailable();
                    } finally {
                        finished = true;
                    }
                });
                const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout });
                if (!response?.ok()) throw unavailable();
                await inspectPage(page, url.origin);
                if (!await page.$('#placa') || !await page.$('#data') || !await page.$('#pesquisar') || !await page.$('#resultado')) throw changed();
                await page.$eval('#data', (element: any) => { element.value = ''; element.dispatchEvent(new Event('change', { bubbles: true })); });
                await page.type('#placa', placa);
                await inspectPage(page, url.origin);
                await page.click('#pesquisar');
                const deadline = Date.now() + timeout;
                while (Date.now() < deadline) {
                    if (failure) throw failure;
                    await inspectPage(page, url.origin);
                    if (finished && expected) {
                        const html = await page.$eval('#resultado', (element: any) => element.innerHTML as string);
                        let visible: Resumo | undefined;
                        try { visible = readSummary(html, placa); } catch {
                            // O jQuery pode terminar a rede antes de substituir o resultado provisório.
                        }
                        if (JSON.stringify(visible) === JSON.stringify(expected)) {
                            return { fonte: 'DER-MG', cobertura, publicacoes: expected.publicacoes, ocorrencias: [], aitsConfirmados: false };
                        }
                    }
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
                if (finished) throw changed();
                throw new PortalError('DER_MG_EDITAIS_TIMEOUT', 'Os editais do DER-MG não concluíram a consulta no tempo esperado.', 504);
            } finally {
                await browser.close();
            }
        });
    }
}

export const editaisDerMG = new EditaisDerMG();
