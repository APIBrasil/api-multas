"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.derMg = exports.obterPlacaAnteriorConfirmada = exports.descreverErroDerMG = void 0;
const limiteNavegadores_1 = require("../utils/limiteNavegadores");
const puppeteer_1 = __importDefault(require("puppeteer"));
const serviceUrl = 'https://portal.der.mg.gov.br/obras-multas-frontend/#/consulta-autos';
const timeout = 12000;
const coverage = 'Autos de infração do órgão 113200 - DER/MG. O portal informa os últimos 5 anos; esse aviso não garante o período dos registros retornados. Não inclui outros órgãos nem confirma saldo para pagamento.';
class PortalError extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function changed() {
    return new PortalError('DER_MG_PORTAL_CHANGED', 'O DER-MG não apresentou um formulário ou resultado completo e reconhecido.');
}
function unavailable() {
    return new PortalError('DER_MG_PORTAL_UNAVAILABLE', 'Não foi possível concluir a consulta pública ao DER-MG.');
}
function descreverErroDerMG(error) {
    const failure = error instanceof PortalError ? error :
        error instanceof Error && error.name === 'TimeoutError'
            ? new PortalError('DER_MG_PORTAL_TIMEOUT', 'O DER-MG não concluiu a consulta no tempo esperado.', 504)
            : unavailable();
    return { status: failure.status, code: failure.code, message: failure.message };
}
exports.descreverErroDerMG = descreverErroDerMG;
function normalized(text) {
    return text.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function comparablePlate(plate) {
    const value = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
    // A conversão oficial altera apenas a quinta posição: 0..9 corresponde a A..J.
    return /^[A-Z]{3}[0-9][A-J][0-9]{2}$/.test(value)
        ? value.slice(0, 4) + (value.charCodeAt(4) - 65) + value.slice(5)
        : value;
}
function obterPlacaAnteriorConfirmada(resultado, placa, renavam) {
    if (!resultado || !renavam || resultado.renavam !== renavam || resultado.placa !== placa)
        return undefined;
    if (!/^[A-Z]{3}[0-9][A-J][0-9]{2}$/.test(placa))
        return undefined;
    for (const auto of resultado.autos) {
        const informada = auto.placa.trim().toUpperCase();
        if (!/^[A-Z]{3}-?[0-9]{4}$/.test(informada))
            continue;
        const anterior = informada.replace('-', '');
        // A conversão só verifica a placa publicada no auto consultado com o mesmo Renavam.
        if (anterior !== placa && comparablePlate(anterior) === comparablePlate(placa))
            return anterior;
    }
    return undefined;
}
exports.obterPlacaAnteriorConfirmada = obterPlacaAnteriorConfirmada;
async function readCards(page) {
    return page.$$eval('p', (paragraphs) => {
        const visible = (element) => element.getClientRects().length > 0;
        const text = (element) => ((element === null || element === void 0 ? void 0 : element.innerText) || '').trim();
        const required = ['Data da Infração', 'Auto da Infração', 'Descrição', 'Placa', 'Valor', 'Local'];
        const anchors = paragraphs.filter(element => visible(element) && text(element.previousElementSibling) === 'Auto da Infração');
        return anchors.map(anchor => {
            let container = anchor.parentElement;
            while (container && container.tagName !== 'BODY') {
                const fields = Array.from(container.querySelectorAll('p'))
                    .filter(element => visible(element) && element.previousElementSibling && visible(element.previousElementSibling))
                    .map(element => ({ label: text(element.previousElementSibling), value: text(element) }));
                const labels = fields.map(field => field.label);
                if (labels.filter(label => label === 'Auto da Infração').length > 1)
                    return null;
                if (required.every(label => labels.includes(label)))
                    return fields;
                container = container.parentElement;
            }
            return null;
        });
    });
}
function parseCard(fields, plate) {
    const values = new Map(fields.map(field => [normalized(field.label), field.value]));
    const required = ['data da infracao', 'auto da infracao', 'descricao', 'placa', 'valor', 'local'];
    if (required.some(label => !values.get(label)))
        throw changed();
    const displayedPlate = values.get('placa');
    if (comparablePlate(displayedPlate) !== comparablePlate(plate))
        throw changed();
    const amount = values.get('valor');
    if (!/^(?:R\$\s*)?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/.test(amount))
        throw changed();
    const status = values.get('situacao') || values.get('status');
    return {
        numero_auto: values.get('auto da infracao'),
        data_infracao: values.get('data da infracao'),
        ...(values.get('tip.') && { tipificacao: values.get('tip.') }),
        descricao: values.get('descricao'),
        placa: displayedPlate,
        valor: Number(amount.replace(/^R\$\s*/, '').replace(/\./g, '').replace(',', '.')),
        local: values.get('local'),
        ...(values.get('autuacao') && { publicacao_autuacao: values.get('autuacao') }),
        ...(values.get('penalidade') && { publicacao_penalidade: values.get('penalidade') }),
        ...(status && { situacao: status }),
    };
}
async function inspectPage(page, origin) {
    if (new URL(page.url()).origin !== origin)
        throw changed();
    const captcha = await page.$$eval('iframe,[id*="captcha"],[class*="captcha"],input[name*="captcha"]', (elements) => elements.some(element => element.getClientRects().length > 0 &&
        (element.tagName !== 'IFRAME' || /captcha/i.test((element.src || '') + (element.title || '')))));
    if (captcha) {
        throw new PortalError('DER_MG_CAPTCHA_REQUIRED', 'O DER-MG exige a resolução manual de um captcha.', 503);
    }
    const body = await page.$eval('body', (element) => element.innerText);
    const lines = body.split(/\n+/).map(normalized);
    if (lines.some(line => /(?:entrar|login|autenticar).{0,40}gov\.br/.test(line)) || await page.$('input[type="password"]')) {
        throw new PortalError('DER_MG_LOGIN_REQUIRED', 'O DER-MG exige autenticação para continuar a consulta.', 503);
    }
    const morePages = await page.$$eval('button,a', (elements) => elements.some(element => {
        const text = (element.getAttribute('aria-label') || element.getAttribute('title') || element.innerText || '')
            .trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        return element.getClientRects().length > 0 && !element.disabled && element.getAttribute('aria-disabled') !== 'true' &&
            /^(proxima(?: pagina)?|next(?: page)?)$/.test(text);
    }));
    if (morePages)
        throw changed();
    if (lines.some(line => /^(?:ocorreu (?:um )?erro|erro ao consultar|nao foi possivel (?:consultar|concluir|realizar))/.test(line)))
        throw unavailable();
    const cards = await readCards(page);
    if (cards.some(card => card === null))
        throw changed();
    const empty = lines.some(line => /^(?:nenhum auto de infracao encontrado(?: para o veiculo informado)?|nenhuma infracao encontrada|nenhum registro encontrado)[.!]?$/.test(line));
    if (empty && cards.length)
        throw changed();
    return { cards: cards, empty, busy: lines.some(line => /^(?:aguarde|carregando)/.test(line)) };
}
class DerMg {
    constructor() {
        this.index = async (req, res) => {
            try {
                return res.json(await this.scrap(req.body.placa, req.body.renavam));
            }
            catch (error) {
                const { status, ...failure } = descreverErroDerMG(error);
                return res.status(status).json({ ...failure, fonte: 'DER-MG' });
            }
        };
    }
    async scrap(placa, renavam) {
        const url = new URL(process.env.MG_DER_URL || serviceUrl);
        if (!['http:', 'https:'].includes(url.protocol))
            throw changed();
        return limiteNavegadores_1.navegadoresPublicos.executar(async () => {
            const browser = await puppeteer_1.default.launch({ headless: 'new', timeout });
            try {
                const page = await browser.newPage();
                page.setDefaultTimeout(timeout);
                let blocked = false;
                let failed = false;
                await page.setRequestInterception(true);
                page.on('request', request => {
                    const sendsData = request.isNavigationRequest() || ['xhr', 'fetch'].includes(request.resourceType());
                    if (sendsData && new URL(request.url()).origin !== url.origin) {
                        // O portal carrega Analytics; bloquear esse acessório não invalida o resultado oficial.
                        blocked = blocked || request.isNavigationRequest();
                        void request.abort();
                    }
                    else {
                        void request.continue();
                    }
                });
                page.on('response', response => {
                    if (['document', 'xhr', 'fetch'].includes(response.request().resourceType()) && response.status() >= 400)
                        failed = true;
                });
                const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout });
                if (response && !response.ok())
                    throw unavailable();
                await page.waitForSelector('body');
                const initial = await inspectPage(page, url.origin);
                if (initial.cards.length || initial.empty)
                    throw changed();
                try {
                    await page.waitForSelector('input[name="placa"]', { visible: true, timeout });
                    await page.waitForSelector('input[name="renavam"]', { visible: true, timeout });
                }
                catch (_a) {
                    await inspectPage(page, url.origin);
                    throw changed();
                }
                const formAction = await page.$eval('input[name="placa"]', (element) => { var _a; return ((_a = element.closest('form')) === null || _a === void 0 ? void 0 : _a.getAttribute('action')) || ''; });
                if (formAction && new URL(formAction, url.href).origin !== url.origin)
                    throw changed();
                const ready = await inspectPage(page, url.origin);
                if (ready.cards.length || ready.empty)
                    throw changed();
                await page.type('input[name="placa"]', placa);
                await inspectPage(page, url.origin);
                await page.type('input[name="renavam"]', renavam);
                await inspectPage(page, url.origin);
                const buttons = await page.$$('button,input[type="submit"]');
                let submitted = false;
                for (const button of buttons) {
                    const state = await button.evaluate((element) => ({
                        text: (element.innerText || element.value || '').trim(),
                        disabled: element.disabled,
                        action: element.getAttribute('formaction'),
                    }));
                    if (state.text !== 'Consultar' || state.disabled)
                        continue;
                    if (state.action && new URL(state.action, url.href).origin !== url.origin)
                        throw changed();
                    await button.click();
                    submitted = true;
                    break;
                }
                if (!submitted)
                    throw changed();
                const deadline = Date.now() + timeout;
                let busy = false;
                while (Date.now() < deadline) {
                    if (blocked)
                        throw changed();
                    if (failed)
                        throw unavailable();
                    const state = await inspectPage(page, url.origin);
                    if (state.cards.length || state.empty) {
                        return {
                            placa, renavam, fonte: 'DER-MG', cobertura: coverage,
                            filtros: {
                                consulta: 'Placa e Renavam; número do auto não informado.',
                                periodo: 'Aviso do portal: últimos 5 anos. Sem filtro adicional de datas.',
                                pagamento: 'Sem filtro de pagamento; autos não equivalem a multas pendentes ou pagáveis.',
                            },
                            autos: state.cards.map(fields => parseCard(fields, placa)),
                        };
                    }
                    busy = state.busy;
                    await new Promise(resolve => setTimeout(resolve, 200));
                }
                if (busy)
                    throw new PortalError('DER_MG_PORTAL_TIMEOUT', 'O DER-MG não concluiu a consulta no tempo esperado.', 504);
                throw changed();
            }
            finally {
                await browser.close();
            }
        });
    }
}
exports.derMg = new DerMg();
