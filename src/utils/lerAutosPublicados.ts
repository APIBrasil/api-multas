import { Browser } from 'puppeteer';
import { extrairAitsDetranMG, extrairChassisDiarioMG } from './diarioMG';

type Referencia = { url?: string; pagina: number };
type Leitura = { aitsDetran?: string[]; chassis?: string[] };

// Cada link abre o PDF de uma edição inteira, mesmo quando a referência aponta para uma página.
const leiturasSimultaneas = 2;
const tempoDeLeitura = 15000;

async function lerPagina(browser: Browser, referencia: Referencia, placa: string): Promise<Leitura> {
    if (!referencia.url) return {};
    const pagina = await browser.newPage();
    try {
        const resposta = await pagina.goto(referencia.url, { waitUntil: 'domcontentloaded', timeout: tempoDeLeitura });
        if (!resposta?.ok()) return {};
        const seletor = `[data-page-number="${referencia.pagina}"][data-loaded="true"] .textLayer span`;
        await pagina.waitForSelector(seletor, { timeout: tempoDeLeitura });
        const trechos = await pagina.$$eval(seletor, (elementos: any[]) => elementos.map(elemento => {
            const { x, y, width, height } = elemento.getBoundingClientRect();
            return { texto: elemento.textContent || '', x, y, largura: width, altura: height };
        }));
        const aitsDetran = extrairAitsDetranMG(trechos.map(t => t.texto).join(' '), placa);
        const chassis = extrairChassisDiarioMG(trechos, placa);
        return chassis.length ? { aitsDetran, chassis } : { aitsDetran };
    } catch {
        // A referência continua válida quando o leitor de PDF falha ou a edição só contém imagens.
        return {};
    } finally {
        await pagina.close();
    }
}

export async function lerAutosPublicados<T extends Referencia>(
    browser: Browser, referencias: T[], placa: string,
): Promise<(T & Leitura)[]> {
    const publicacoes: (T & Leitura)[] = [];
    for (let i = 0; i < referencias.length; i += leiturasSimultaneas) {
        const lote = referencias.slice(i, i + leiturasSimultaneas);
        const lidas = await Promise.all(lote.map(async ref => ({
            ...ref, ...await lerPagina(browser, ref, placa),
        })));
        publicacoes.push(...lidas);
    }
    return publicacoes;
}
