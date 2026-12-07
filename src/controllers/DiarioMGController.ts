import { navegadoresPublicos } from '../utils/limiteNavegadores';
import puppeteer, { HTTPRequest, Page } from 'puppeteer';
import { Request, Response } from 'express';
import { lerAutosPublicados } from '../utils/lerAutosPublicados';
import { dataValida as validDate, resolverPeriodoDiario } from '../utils/periodoDiarioMG';

const serviceUrl = 'https://www.jornalminasgerais.mg.gov.br/';
const source = 'Jornal Minas Gerais';
const notebook = 'Diário do Executivo';
const timeout = 30000;
const pageSize = 20;
const coverage = 'Referências de publicações do Diário do Executivo que mencionam exatamente a placa pesquisada, no intervalo informado. Podem envolver diferentes órgãos e assuntos; não constituem extrato de multas nem comprovam dívida, situação atual ou ausência de infrações. A consulta depende do texto indexado pelo Jornal.';

class PortalError extends Error {
    constructor(readonly code: string, message: string, readonly status = 502) {
        super(message);
    }
}

function changed() {
    return new PortalError('DIARIO_MG_PORTAL_CHANGED', 'O Jornal não apresentou um resultado completo e reconhecido.');
}

function unavailable() {
    return new PortalError('DIARIO_MG_PORTAL_UNAVAILABLE', 'Não foi possível concluir a consulta pública ao Jornal Minas Gerais.');
}

export function descreverErroDiarioMG(error: unknown): { status: number; code: string; message: string; service_url?: string } {
    const failure = error instanceof PortalError ? error : error instanceof Error && error.name === 'TimeoutError'
        ? new PortalError('DIARIO_MG_PORTAL_TIMEOUT', 'O Jornal não concluiu a pesquisa no tempo esperado.', 504)
        : unavailable();
    return { status: failure.status, code: failure.code, message: failure.message };
}

export function prepararConsultaDiarioMG(entrada: unknown): { placa: string; dataInicial: string; dataFinal: string } | undefined {
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return undefined;
    const { placa, dataInicial, dataFinal, anoFabricacao } = entrada as Record<string, unknown>;
    const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const periodo = resolverPeriodoDiario({ dataInicial, dataFinal, anoFabricacao }, hoje);
    if (typeof placa !== 'string' || !/^[A-Z]{3}-?\d[A-Z0-9]\d{2}$/i.test(placa) || !periodo) return undefined;
    return { placa: placa.toUpperCase().replace('-', ''), ...periodo };
}

type Publication = { data: string; caderno: string; pagina: number; url?: string };
type ResultMetadata = { idJornal?: number; dataPublicacao?: string; pagina?: number };
type SearchPage = { number: number; pages: number; total: number; records: ResultMetadata[] };

function searchUrl(base: URL, term: string, from: string, to: string) {
    const url = new URL('/pesquisa', base);
    url.searchParams.set('dadosPesquisa', JSON.stringify({
        PaginaAtual: 1, TamanhoPagina: pageSize, textoPesquisa: term,
        dataPublicacaoInicial: from, dataPublicacaoFinal: to,
        diarioExecutivo: true, diarioMunicipios: false, diarioTerceiros: false,
        edicaoExtra: false, diarioJudiciario: false, diarioLegislativo: false,
    }));
    return url;
}

async function inspectPage(page: Page, origin: string) {
    if (new URL(page.url()).origin !== origin) throw changed();
    const state = await page.$eval('body', (body: any) => {
        const visible = (element: any) => element.getClientRects().length > 0;
        return {
            captcha: [...body.querySelectorAll('iframe[src*="captcha"],iframe[title*="CAPTCHA"],.g-recaptcha,.h-captcha,input[name*="captcha"]')].some(visible),
            login: [...body.querySelectorAll('input[type="password"]')].some(visible),
            error: /(?:erro ao (?:realizar|processar|carregar)|temporariamente indispon[ií]vel|falha na pesquisa)/i.test(body.innerText),
        };
    });
    if (state.captcha) throw new PortalError('DIARIO_MG_CAPTCHA_REQUIRED', 'O Jornal exige verificação humana para continuar.', 503);
    if (state.login) throw new PortalError('DIARIO_MG_LOGIN_REQUIRED', 'O Jornal exige autenticação para continuar.', 503);
    if (state.error) throw unavailable();
}

async function readResult(page: Page, plate: string, term: string, from: string, to: string, expected: SearchPage) {
    const snapshot = await page.$eval('body', (body: any, requestedPlate: string) => {
        const text = (element: any) => (element?.innerText || '').trim();
        const visible = (element: any) => element.getClientRects().length > 0;
        const platePattern = new RegExp('(^|[^A-Z0-9])' + requestedPlate.slice(0, 3) + '-?' + requestedPlate.slice(3) + '(?=$|[^A-Z0-9])', 'i');
        const heading = body.querySelector('h4.titulo-resultado-pesquisa-jornal');
        return {
            heading: text(heading),
            total: text(heading?.querySelector('strong.titulo-resultado-highlight')),
            terms: [...(heading?.querySelectorAll('strong') || [])].map(text),
            active: [...body.querySelectorAll('.item-pagina-active')].filter(visible).map(text),
            next: [...body.querySelectorAll('li.item-pagina.botao-navegacao-unitaria')]
                .filter((element: any) => visible(element) && element.querySelector('i.fa-chevron-right'))
                .map((element: any) => !element.classList.contains('disabled') && element.getAttribute('aria-disabled') !== 'true'),
            cards: [...body.querySelectorAll('.card-publicacao')].filter(visible).map((card: any) => ({
                heading: text(card.querySelector('h5.titulo-dados-jornal')),
                matches: [...card.querySelectorAll('.trecho-pesquisado')].some((snippet: any) =>
                    snippet.querySelector('strong.highlight') && platePattern.test(text(snippet))),
            })),
        };
    }, plate);
    if (!/^\d+$/.test(snapshot.total) || !/resultados? encontrados?/i.test(snapshot.heading) || !snapshot.terms.includes(term)) return undefined;
    const period = /no per[ií]odo de\s+(\d{2})\/(\d{2})\/(\d{4})\s+at[eé]\s+(\d{2})\/(\d{2})\/(\d{4})/i.exec(snapshot.heading.replace(/\s+/g, ' '));
    if (!period || `${period[3]}-${period[2]}-${period[1]}` !== from || `${period[6]}-${period[5]}-${period[4]}` !== to) return undefined;
    const total = Number(snapshot.total);
    if (total !== expected.total || snapshot.cards.length !== expected.records.length) return undefined;
    if (expected.pages > 1 && (snapshot.active.length !== 1 || snapshot.active[0] !== String(expected.number))) return undefined;
    if (snapshot.active.length && (snapshot.active.length !== 1 || snapshot.active[0] !== String(expected.number))) return undefined;
    if (expected.pages > 1 && snapshot.next.length !== 1) return undefined;
    if (snapshot.next.length > 1 || snapshot.next.some((enabled: boolean) => enabled !== (expected.number < expected.pages))) return undefined;
    const publications: Publication[] = [];
    const identities: string[] = [];
    for (let i = 0; i < snapshot.cards.length; i++) {
        const card = snapshot.cards[i];
        const match = /^Data:\s*(\d{2})\/(\d{2})\/(\d{4})\s*\|\s*Caderno:\s*(.*?)\s*\|\s*P[aá]gina:\s*(\d+)\s*$/i.exec(card.heading.replace(/\s+/g, ' '));
        if (!match) throw changed();
        const data = `${match[3]}-${match[2]}-${match[1]}`;
        const pagina = Number(match[5]);
        if (!validDate(data) || data < from || data > to || match[4] !== notebook || !Number.isSafeInteger(pagina) || pagina < 1) throw changed();
        const record = expected.records[i];
        if (record.dataPublicacao?.slice(0, 10) !== data || record.pagina !== pagina) return undefined;
        identities.push(`${data}|${notebook}|${pagina}`);
        if (card.matches) publications.push({ data, caderno: notebook, pagina });
    }
    return { publications, fingerprint: JSON.stringify([...identities].sort()) };
}

function withSource(publication: Publication, metadata: ResultMetadata[], base: URL) {
    const record = metadata.find(item => typeof item.dataPublicacao === 'string' && item.dataPublicacao.slice(0, 10) === publication.data &&
        Number(item.pagina) === publication.pagina && Number.isSafeInteger(item.idJornal) && Number(item.idJornal) > 0);
    if (!record) return publication;
    const url = new URL('/edicao-do-dia', base);
    url.searchParams.set('dados', JSON.stringify({
        dataPublicacaoSelecionada: publication.data + 'T03:00:00.000Z',
        idCadernoEdicaoSelecionado: record.idJornal, paginaSelecionada: publication.pagina, textoPesquisa: '',
    }));
    return { ...publication, url: url.href };
}

async function search(page: Page, url: URL, plate: string, term: string, from: string, to: string) {
    let completed = false;
    let failed = false;
    let completedAt = 0;
    let responseRead = false;
    let currentPage = 1;
    let totalRecords: number | undefined;
    let totalPages: number | undefined;
    let metadata: ResultMetadata[] = [];
    const pending = new Set<HTTPRequest>();
    const isSearch = (request: HTTPRequest) => new URL(request.url()).origin === url.origin &&
        new URL(request.url()).pathname.endsWith('/PesquisarJornaisPaginados') && ['xhr', 'fetch'].includes(request.resourceType());

    await page.setRequestInterception(true);
    page.on('request', request => {
        const destination = new URL(request.url());
        // A pesquisa contém a placa; recursos de terceiros não precisam receber essa navegação.
        if (['http:', 'https:'].includes(destination.protocol) && destination.origin !== url.origin) {
            if (request.isNavigationRequest()) failed = true;
            void request.abort();
            return;
        }
        if (isSearch(request)) pending.add(request);
        void request.continue();
    });
    page.on('response', async response => {
        if (!isSearch(response.request())) return;
        if (!response.ok()) failed = true;
        responseRead = false;
        try {
            if (!/application\/(?:[\w.-]+\+)?json/i.test(response.headers()['content-type'] || '')) {
                failed = true;
                return;
            }
            const payload = await response.json();
            if (!payload || !Array.isArray(payload.dados) || !Array.isArray(payload.erros) || payload.erros.length ||
                !Number.isSafeInteger(payload.totalDeRegistros) || payload.totalDeRegistros < payload.dados.length ||
                payload.paginaAtual !== currentPage || !Number.isSafeInteger(payload.totalDePaginas) || payload.totalDePaginas < 0) {
                failed = true;
                return;
            }
            const pages = Math.ceil(payload.totalDeRegistros / pageSize);
            const expectedCount = Math.min(pageSize, Math.max(0, payload.totalDeRegistros - (currentPage - 1) * pageSize));
            if ((payload.totalDePaginas !== pages && !(pages === 0 && payload.totalDePaginas === 1)) ||
                payload.dados.length !== expectedCount || currentPage > Math.max(1, payload.totalDePaginas) ||
                (totalRecords !== undefined && totalRecords !== payload.totalDeRegistros) ||
                (totalPages !== undefined && totalPages !== payload.totalDePaginas) ||
                payload.dados.some((item: ResultMetadata) => !item || typeof item.dataPublicacao !== 'string' ||
                    !validDate(item.dataPublicacao.slice(0, 10)) || !Number.isSafeInteger(item.pagina) || Number(item.pagina) < 1)) {
                failed = true;
                return;
            }
            totalRecords = payload.totalDeRegistros;
            totalPages = payload.totalDePaginas;
            metadata = payload.dados.map((item: ResultMetadata) => ({
                idJornal: item.idJornal, dataPublicacao: item.dataPublicacao, pagina: item.pagina,
            }));
        } catch {
            failed = true;
        } finally {
            responseRead = true;
        }
    });
    page.on('requestfailed', request => {
        if (pending.delete(request)) failed = true;
    });
    page.on('requestfinished', request => {
        if (pending.delete(request)) {
            completed = true;
            completedAt = Date.now();
        }
    });

    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout });
    if (!response || !response.ok()) throw unavailable();
    const publications: Publication[] = [];
    const seenPages = new Set<string>();
    while (true) {
        const deadline = Date.now() + timeout;
        let result: Awaited<ReturnType<typeof readResult>>;
        while (Date.now() < deadline) {
            await inspectPage(page, url.origin);
            if (failed) throw unavailable();
            // O resumo e os cartões podem continuar na página anterior depois da resposta chegar.
            if (completed && responseRead && pending.size === 0 && Date.now() - completedAt >= 300 &&
                totalRecords !== undefined && totalPages !== undefined) {
                result = await readResult(page, plate, term, from, to, {
                    number: currentPage, pages: totalPages, total: totalRecords, records: metadata,
                });
                if (result) break;
                if (Date.now() - completedAt > 1500) throw changed();
            }
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (!result) throw new PortalError('DIARIO_MG_PORTAL_TIMEOUT', 'O Jornal não concluiu a pesquisa no tempo esperado.', 504);
        if (seenPages.has(result.fingerprint)) throw changed();
        seenPages.add(result.fingerprint);
        publications.push(...result.publications.map(item => withSource(item, metadata, url)));
        if (currentPage >= Math.max(1, totalPages || 0)) return { publications, pages: currentPage };

        const next = 'li.item-pagina.botao-navegacao-unitaria:not(.disabled):has(i.fa-chevron-right)';
        if ((await page.$$(next)).length !== 1) throw changed();
        currentPage++;
        completed = false;
        responseRead = false;
        completedAt = 0;
        metadata = [];
        await page.click(next);
    }
}

class DiarioMg {
    index = async (req: Request, res: Response) => {
        const consulta = prepararConsultaDiarioMG(req.body);
        if (!consulta) {
            return res.status(400).json({ code: 'DIARIO_MG_INVALID_INPUT', message: 'Informe uma placa válida e dataInicial/dataFinal reais no formato YYYY-MM-DD, em ordem cronológica. Quando informado, anoFabricacao deve ter quatro dígitos, não ser futuro e ser compatível com o período.' });
        }
        try {
            return res.json(await this.scrap(consulta.placa, consulta.dataInicial, consulta.dataFinal));
        } catch (error) {
            const { status, ...failure } = descreverErroDiarioMG(error);
            return res.status(status).json({ ...failure, fonte: source });
        }
    };

    async scrap(plate: string, from: string, to: string) {
        const base = new URL(process.env.MG_DIARIO_URL || serviceUrl);
        if (!['http:', 'https:'].includes(base.protocol)) throw changed();
        const terms = [plate, plate.slice(0, 3) + '-' + plate.slice(3)];
        return navegadoresPublicos.executar(async () => {
            const browser = await puppeteer.launch({ headless: 'new', timeout });
            try {
                const publications = new Map<string, Publication>();
                const urls: string[] = [];
                const pagesByTerm: Record<string, number> = {};
                for (const term of terms) {
                    const page = await browser.newPage();
                    page.setDefaultTimeout(timeout);
                    const url = searchUrl(base, term, from, to);
                    urls.push(url.href);
                    try {
                        const result = await search(page, url, plate, term, from, to);
                        pagesByTerm[term] = result.pages;
                        for (const publication of result.publications) {
                            const key = `${publication.data}|${publication.caderno}|${publication.pagina}`;
                            if (!publications.has(key) || publication.url) publications.set(key, publication);
                        }
                    } finally {
                        await page.close();
                    }
                }
                return {
                    placa: plate, fonte: source, cobertura: coverage,
                    filtros: { dataInicial: from, dataFinal: to, caderno: notebook, termos: terms },
                    publicacoes: await lerAutosPublicados(browser, [...publications.values()], plate), parcial: false,
                    paginacao: { paginasPorGrafia: pagesByTerm, tamanhoPagina: pageSize },
                    urlsConsultadas: urls,
                };
            } finally {
                await browser.close();
            }
        });
    }
}

export const diarioMg = new DiarioMg();
