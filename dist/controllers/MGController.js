"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.mg = exports.descreverErroDetranMG = void 0;
const limiteNavegadores_1 = require("../utils/limiteNavegadores");
const puppeteer_1 = __importDefault(require("puppeteer"));
const validation_1 = __importDefault(require("../validations/validation"));
const DERMGController_1 = require("./DERMGController");
const DiarioMGController_1 = require("./DiarioMGController");
const consultaConjuntaMG_1 = require("./consultaConjuntaMG");
const serviceUrl = 'https://www.mg.gov.br/servico/consultar-situacao-do-veiculo';
const timeout = 12000;
class PortalError extends Error {
    constructor(code, message, status = 502) {
        super(message);
        this.code = code;
        this.status = status;
    }
}
function changed() {
    return new PortalError('MG_PORTAL_CHANGED', 'O portal de Minas Gerais não apresentou um formulário ou resultado reconhecido.');
}
function loginRequired() {
    return new PortalError('MG_LOGIN_REQUIRED', 'O extrato estadual exige login Gov.br. Use fonte="diario" e um período para pesquisar publicações oficiais ou fonte="der" para consultar autos do DER-MG.', 503);
}
function descreverErroDetranMG(error) {
    const failure = error instanceof PortalError ? error :
        new PortalError('MG_PORTAL_UNAVAILABLE', 'Não foi possível concluir a consulta ao portal de Minas Gerais.');
    return {
        status: failure.status, code: failure.code, message: failure.message,
        ...(failure.code === 'MG_LOGIN_REQUIRED' && { service_url: serviceUrl }),
    };
}
exports.descreverErroDetranMG = descreverErroDetranMG;
async function readResult(page) {
    const tables = await page.$$eval('table', tables => tables.filter(table => table.getClientRects().length)
        .map(table => Array.from(table.rows)
        .filter(row => row.getClientRects().length)
        .map(row => Array.from(row.cells, cell => cell.innerText.trim()))));
    const columns = ['sequencia', 'processo', 'descricao', 'local', 'valor'];
    for (const rows of tables) {
        const labels = rows.map(row => row.map(cell => cell.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()));
        const header = labels.findIndex(names => columns.every(name => names.includes(name)));
        if (header < 0 || rows.length <= header + 1)
            continue;
        const positions = columns.map(name => labels[header].indexOf(name));
        const multas = rows.slice(header + 1).map(row => {
            const [sequencia, processo, descricao, local, amount] = positions.map(i => row[i]);
            if (!sequencia || !processo || !descricao || !local ||
                !/^(?:R\$\s*)?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/.test(amount || ''))
                throw changed();
            return { sequencia, processo, descricao, local, valor: Number(amount.replace(/^R\$\s*/, '').replace(/\./g, '').replace(',', '.')) };
        });
        return { kind: 'multas', multas };
    }
    const text = await page.$eval('body', body => body.innerText);
    if (/^(?:nenhuma multa (?:encontrada|registrada)(?: para (?:este|esse) ve[ií]culo)?|n[aã]o h[áa] multas para (?:este|esse) ve[ií]culo)[.!]?$/im.test(text)) {
        return { kind: 'multas', multas: [] };
    }
    if (/(?:login|entrar).{0,50}gov\.br/i.test(text))
        throw loginRequired();
    const details = await page.$$eval('a.link-padrao[href]', links => { var _a; return (_a = links.find(link => link.getClientRects().length && /extrato|multas|detalh/i.test(link.innerText))) === null || _a === void 0 ? void 0 : _a.href; });
    return details ? { kind: 'details', href: String(details) } : undefined;
}
async function navigate(page, url, origin) {
    if (new URL(url).origin !== origin)
        throw changed();
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    if (response && !response.ok())
        throw new PortalError('MG_PORTAL_UNAVAILABLE', 'Falha ao acessar o portal de Minas Gerais.');
}
async function readStatement(page, origin) {
    const deadline = Date.now() + timeout;
    let followedDetails = false;
    while (Date.now() < deadline) {
        const result = await readResult(page).catch(error => {
            if (!/Execution context was destroyed|Cannot find context with specified id/.test(String(error)))
                throw error;
        });
        if (result && result.kind === 'multas')
            return result.multas;
        if (result && result.kind === 'details' && !followedDetails) {
            await navigate(page, result.href, origin);
            followedDetails = true;
        }
        else {
            await new Promise(resolve => setTimeout(resolve, 200));
        }
    }
    throw changed();
}
async function findForm(page, origin) {
    const selector = 'form:has(input#placa):has(input#renavam)';
    for (let step = 0; step < 2; step++) {
        if (await page.$(selector)) {
            if (new URL(page.url()).origin !== origin)
                throw changed();
            return selector;
        }
        const text = await page.$eval('body', el => el.innerText);
        if (/(?:login|entrar).{0,50}gov\.br/i.test(text) || new URL(page.url()).hostname === 'sso.acesso.gov.br') {
            throw loginRequired();
        }
        const vehicleUrl = await page.$$eval('a[href]', links => { var _a; return (_a = links.find(link => /multas vinculadas ao ve[ií]culo/i.test(link.innerText))) === null || _a === void 0 ? void 0 : _a.href; });
        if (!vehicleUrl || step !== 0)
            break;
        await navigate(page, vehicleUrl, origin);
    }
    throw changed();
}
class Mg {
    constructor() {
        this.index = async (req, res) => {
            const { fonte = 'todas' } = req.body;
            if (fonte === 'todas')
                return (0, consultaConjuntaMG_1.consultarMultasMG)(req, res, (placa, renavam) => this.scrap(placa, renavam), descreverErroDetranMG);
            if (fonte === 'diario')
                return DiarioMGController_1.diarioMg.index(req, res);
            const { placa, renavam } = req.body;
            if (typeof placa !== 'string' || typeof renavam !== 'string') {
                return res.status(400).json({ message: 'Placa e Renavam devem ser informados como texto.' });
            }
            const errors = validation_1.default.generic(placa, renavam);
            if (errors)
                return res.status(400).json(errors);
            if (fonte === 'der')
                return DERMGController_1.derMg.index(req, res);
            if (fonte !== 'detran')
                return res.status(400).json({ message: 'Use a fonte todas, detran, diario ou der para MG.' });
            try {
                return res.json(await this.scrap(placa, renavam));
            }
            catch (error) {
                const { status, ...failure } = descreverErroDetranMG(error);
                return res.status(status).json(failure);
            }
        };
    }
    async scrap(placa, renavam) {
        const url = new URL(process.env.MG_URL || serviceUrl);
        return limiteNavegadores_1.navegadoresPublicos.executar(async () => {
            const browser = await puppeteer_1.default.launch({ headless: 'new', timeout });
            try {
                const page = await browser.newPage();
                page.setDefaultTimeout(timeout);
                await navigate(page, url.href, url.origin);
                const form = await findForm(page, url.origin);
                const submit = form + ' :is(button[type="submit"],button:not([type]),input[type="submit"])';
                if (!(await page.$(submit)))
                    throw changed();
                const destination = await page.$eval(submit, el => { var _a; return el.getAttribute('formaction') || ((_a = el.closest('form')) === null || _a === void 0 ? void 0 : _a.action); });
                if (!destination || new URL(destination, page.url()).origin !== url.origin)
                    throw changed();
                if (await readResult(page))
                    throw changed();
                await page.type(form + ' #placa', placa);
                await page.type(form + ' #renavam', renavam);
                await page.click(submit);
                return { placa, renavam, multas: await readStatement(page, url.origin) };
            }
            finally {
                await browser.close();
            }
        });
    }
}
exports.mg = new Mg();
