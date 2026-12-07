import type { ElementoExtrato, PaginaExtratoSefMG } from './paginaExtratoSefMG';

type OcorrenciaFiscal = { exercicio: number; descricao: string; valor: number };
type GrupoFiscal = { ocorrencia: OcorrenciaFiscal[] | null; totalDebito: number | null };

export type ResultadoFiscalMG = {
    exercicios: number[];
    consultadoEm: string | null;
    debitosIPVA: GrupoFiscal;
    debitosLicenciamento: GrupoFiscal;
};

type Parcela = { descricao: string; situacao: string; campos: string[][] };
type Exercicio = { ano: number; parcelas: Parcela[] };
type ValoresParaPagamento = Map<number, Map<string, string>>;
function extratoInvalido() {
    return Object.assign(new Error('O extrato fiscal da SEF-MG está incompleto ou pertence a outro veículo.'), {
        code: 'MG_SEF_EXTRATO_INVALIDO',
    });
}

function dataDaConsulta(texto: string): string | null {
    const data = /^Consulta realizada em (\d{2})\/(\d{2})\/(\d{4}) às (\d{2}):(\d{2}):(\d{2})\s*!?$/i.exec(texto);
    if (!data) return null;
    const [dia, mes, ano, hora, minuto, segundo] = data.slice(1).map(Number);
    const calendario = new Date(Date.UTC(ano, mes - 1, dia, hora, minuto, segundo));
    if (ano < 2020 || mes < 1 || mes > 12 || calendario.getUTCDate() !== dia || hora > 23 || minuto > 59 || segundo > 59) return null;
    // O portal informa hora de Brasília (UTC-3 nos exercícios atendidos).
    return new Date(calendario.getTime() + 3 * 3600000).toISOString();
}

async function lerCabecalho(page: PaginaExtratoSefMG, placa: string, renavam: string) {
    const cabecalho = await page.$eval('body', (body: ElementoExtrato) => {
        const unico = (raiz: ElementoExtrato, seletor: string) => {
            const elementos = raiz.querySelectorAll(seletor);
            return elementos.length === 1 ? elementos[0] : undefined;
        };
        const texto = (el?: ElementoExtrato) => el?.innerText.replace(/\s+/g, ' ').trim() ?? '';
        const veiculo = unico(body, 'section#info-proprietario-veiculo');
        const detalhes = unico(body, 'section#detalhamento-valores');
        if (!veiculo || !detalhes) return null;
        const datas = Array.from(body.querySelectorAll('main strong'), el => {
            const rotulo = texto(el);
            return /^Consulta realizada$/i.test(rotulo) ? texto(el.parentElement ?? undefined) : rotulo;
        })
            .filter(t => /^Consulta realizada em /i.test(t));
        const paineis = Array.from(detalhes.querySelectorAll('[data-testid^="detalhamento-accordion-"]'))
            .filter(el => /^detalhamento-accordion-\d+$/.test(el.getAttribute('data-testid')!));
        const resumos = detalhes.querySelectorAll('[data-testid^="detalhamento-accordion-summary-"]');
        if (!paineis.length || paineis.length !== resumos.length) return null;
        const anos: number[] = [];
        for (const painel of paineis) {
            const ano = painel.getAttribute('data-testid')!.slice('detalhamento-accordion-'.length);
            const resumo = unico(painel, '[role="button"][data-testid="detalhamento-accordion-summary-' + ano + '"]');
            if (!/^\d{4}$/.test(ano) || !resumo || !['true', 'false'].includes(resumo.getAttribute('aria-expanded') ?? '') ||
                texto(unico(resumo, 'span[data-testid="detalhamento-accordion-period"]')) !== ano) return null;
            anos.push(Number(ano));
        }
        return {
            anos, data: datas.length === 1 ? datas[0] : '',
            placa: texto(unico(veiculo, '[data-testid="info-placa"]')),
            renavam: texto(unico(veiculo, '[data-testid="info-renavam"]')),
        };
    });
    if (!cabecalho || new Set(cabecalho.anos).size !== cabecalho.anos.length) throw extratoInvalido();
    const placaExibida = /^Placa\s*:?\s*([a-z]{3}-?\d[a-z\d]\d{2})$/i.exec(cabecalho.placa)?.[1];
    const renavamExibido = /^Renavam\s*:?\s*(\d{1,11})$/i.exec(cabecalho.renavam)?.[1];
    if (!placaExibida || placaExibida.toUpperCase().replace('-', '') !== placa.trim().toUpperCase().replace('-', '') ||
        !/^\d{1,11}$/.test(renavam) || !renavamExibido || renavamExibido.padStart(11, '0') !== renavam.padStart(11, '0')) throw extratoInvalido();
    return { exercicios: cabecalho.anos, consultadoEm: dataDaConsulta(cabecalho.data) };
}

async function lerParcelas(page: PaginaExtratoSefMG, ano: number): Promise<Parcela[]> {
    const painel = 'section#detalhamento-valores [data-testid="detalhamento-accordion-' + ano + '"]';
    const resumo = painel + ' [data-testid="detalhamento-accordion-summary-' + ano + '"]';
    if (await page.$eval(resumo, (el: ElementoExtrato) => el.getAttribute('aria-expanded') === 'false')) {
        await page.click(resumo + ' span[data-testid="detalhamento-accordion-period"]');
    }
    const regiao = painel + ' [role="region"]';
    await page.waitForSelector(regiao + ' h5', { visible: true, timeout: 3000 });
    if (!await page.$eval(resumo, (el: ElementoExtrato) => el.getAttribute('aria-expanded') === 'true')) throw extratoInvalido();
    const parcelas = await page.$$eval(regiao, (regioes: ElementoExtrato[], exercicio: number) => {
        if (regioes.length !== 1) return null;
        const secao = regioes[0];
        const texto = (el: ElementoExtrato) => el.innerText.replace(/\s+/g, ' ').trim();
        const linhas = [];
        const cartoesLidos = new Set<ElementoExtrato>();
        for (const titulo of Array.from(secao.querySelectorAll('h5'))) {
            if (texto(titulo).toUpperCase() === exercicio + ' - IPVA AUTUADO') {
                linhas.push({ descricao: 'IPVA', situacao: 'Autuado', campos: [] });
                continue;
            }
            let cartao = titulo.parentElement;
            while (cartao && cartao !== secao && !cartao.querySelectorAll(':scope > p').length) cartao = cartao.parentElement;
            if (!cartao || cartao === secao || cartao.querySelectorAll('h5').length !== 1) return null;
            const situacoes = cartao.querySelectorAll(':scope > p');
            if (situacoes.length !== 1) return null;
            const campos = Array.from(cartao.querySelectorAll('tr'), linha => Array.from(linha.cells, texto));
            linhas.push({ descricao: texto(titulo), situacao: texto(situacoes[0]), campos });
            cartoesLidos.add(cartao);
        }
        const cartoesComTabela = Array.from(secao.querySelectorAll('div:has(> p):has(> table)'));
        if (cartoesComTabela.some(cartao => !cartoesLidos.has(cartao))) return null;
        return linhas;
    }, ano);
    if (!parcelas?.length) throw extratoInvalido();
    return parcelas;
}

async function lerValoresParaPagamento(page: PaginaExtratoSefMG, exercicios: number[]): Promise<ValoresParaPagamento> {
    const linhas = await page.$eval('main', (main: ElementoExtrato) => {
        const texto = (el: ElementoExtrato) => el.innerText.replace(/\s+/g, ' ').trim();
        const titulos = Array.from(main.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"],caption'))
            .filter(el => /^total disponível para pagamento$/i.test(texto(el)));
        if (!titulos.length) return [];
        if (titulos.length !== 1) return null;
        const titulo = titulos[0];
        const limite = titulo.closest('section,article,main');
        let container = titulo.parentElement;
        while (container && container !== limite && !container.querySelectorAll('table').length) container = container.parentElement;
        const tabelas = container?.querySelectorAll('table');
        const tabela = titulo.closest('table') ?? (tabelas?.length === 1 ? tabelas[0] : undefined);
        return tabela ? Array.from(tabela.rows, linha => Array.from(linha.cells, texto)) : null;
    });
    const resultado: ValoresParaPagamento = new Map();
    if (!linhas) throw extratoInvalido();
    if (!linhas.length) return resultado;
    const [cabecalho, ...registros] = linhas;
    const colunas = cabecalho.map(c => c.toLowerCase());
    const esperadas = ['exercícios', 'cota única', 'ipva 1', 'ipva 2', 'ipva 3', 'taxa lic. única', 'total'];
    if (colunas.length !== esperadas.length || !esperadas.every(c => colunas.includes(c))) throw extratoInvalido();
    for (const valores of registros) {
        const ano = valores[colunas.indexOf('exercícios')];
        if (valores.length !== colunas.length || !/^\d{4}$/.test(ano) || !exercicios.includes(Number(ano)) ||
            resultado.has(Number(ano))) throw extratoInvalido();
        resultado.set(Number(ano), new Map(colunas.map((coluna, i) => [coluna, valores[i]])));
    }
    return resultado;
}

function emCentavos(texto?: string): number | null {
    const valor = /^R\$\s*((?:0|[1-9]\d*|[1-9]\d{0,2}(?:\.\d{3})+)),(\d{2})$/.exec(texto ?? '');
    if (!valor) return null;
    const centavos = Number(valor[1].replace(/\./g, '') + valor[2]);
    return centavos > 0 && Number.isSafeInteger(centavos) ? centavos : null;
}

function campo(parcela: Parcela, rotulo: RegExp): string | undefined {
    const correspondentes = parcela.campos.filter(([titulo]) => rotulo.test(titulo));
    if (!correspondentes.length) return undefined;
    return correspondentes.length === 1 && correspondentes[0].length === 2 ? correspondentes[0][1] : '';
}

function vencimentoValido(texto?: string): boolean {
    const partes = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto ?? '');
    if (!partes) return false;
    const [dia, mes, ano] = partes.slice(1).map(Number);
    const data = new Date(Date.UTC(ano, mes - 1, dia));
    return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
}

function colunaDePagamento(parcela: Parcela): string {
    if (/^licenciamento$/i.test(parcela.descricao)) return 'taxa lic. única';
    if (/^cota única/i.test(parcela.descricao)) return 'cota única';
    return parcela.descricao.toLowerCase().replace(/^parcela /, '');
}

function saldoEmCentavos(parcela: Parcela, disponivel?: string): number | null {
    const saldo = campo(parcela, /^(saldo|valor) a pagar\s*:?$/i);
    if (/^pago$/i.test(parcela.situacao)) return saldo === undefined && (disponivel === undefined || disponivel === '-') ? 0 : null;
    if (/^atrasado$/i.test(parcela.situacao)) {
        // O cartão informa apenas "Valor". A tabela de pagamento identifica o importe exigível dessa parcela.
        if (!vencimentoValido(campo(parcela, /^vencimento\s*:$/i)) || saldo !== undefined) return null;
        const valor = emCentavos(campo(parcela, /^valor\s*:$/i));
        return valor === emCentavos(disponivel) ? valor : null;
    }
    if (!/^(em aberto|pendente|vencido)$/i.test(parcela.situacao)) return null;
    const valor = emCentavos(saldo);
    return disponivel === undefined || valor === emCentavos(disponivel) ? valor : null;
}

function selecionarIPVA(parcelas: Parcela[], valores?: Map<string, string>): Parcela[] | null {
    const ipva = parcelas.filter(p => /ipva/i.test(p.descricao));
    const explicadas = new Set(ipva.map(colunaDePagamento));
    const cobrancaSemCartao = ['cota única', 'ipva 1', 'ipva 2', 'ipva 3']
        .some(coluna => valores && valores.get(coluna) !== '-' && !explicadas.has(coluna));
    if (cobrancaSemCartao) return null;
    if (ipva.length === 1 && /^cota única ipva(?:\s*\(-\d+(?:[.,]\d+)?%\))?$/i.test(ipva[0].descricao)) return ipva;
    const numeros = ipva.map(p => /^parcela ipva ([1-3])$/i.exec(p.descricao)?.[1]).sort().join(',');
    return numeros === '1,2,3' ? ipva : null;
}

function calcularGrupo(exercicios: Exercicio[], tributo: 'IPVA' | 'Licenciamento', tabela: ValoresParaPagamento): GrupoFiscal {
    let total = 0;
    let completo = true;
    const ocorrencias: OcorrenciaFiscal[] = [];
    for (const { ano, parcelas } of exercicios) {
        const valores = tabela.get(ano);
        const grupo = tributo === 'IPVA' ? selecionarIPVA(parcelas, valores) : parcelas.filter(p => /licenciamento/i.test(p.descricao));
        if (!grupo || (tributo === 'Licenciamento' && (grupo.length !== 1 || !/^licenciamento$/i.test(grupo[0].descricao)))) {
            completo = false;
            continue;
        }
        const saldos = grupo.map(parcela => saldoEmCentavos(parcela, valores?.get(colunaDePagamento(parcela))));
        if (saldos.some(centavos => centavos === null)) {
            completo = false;
            continue;
        }
        for (const [i, centavos] of saldos.entries()) {
            if (centavos) {
                ocorrencias.push({ exercicio: ano, descricao: grupo[i].descricao, valor: centavos / 100 });
                total += centavos;
            }
        }
    }
    return { ocorrencia: ocorrencias.length ? ocorrencias : null, totalDebito: completo && Number.isSafeInteger(total) ? total / 100 : null };
}

export async function lerExtratoSefMG(page: PaginaExtratoSefMG, placa: string, renavam: string): Promise<ResultadoFiscalMG> {
    try {
        await page.waitForSelector('section#detalhamento-valores', { visible: true, timeout: 3000 });
        const cabecalho = await lerCabecalho(page, placa, renavam);
        const tabela = await lerValoresParaPagamento(page, cabecalho.exercicios);
        const exercicios: Exercicio[] = [];
        for (const ano of cabecalho.exercicios) {
            const parcelas = await lerParcelas(page, ano);
            if (parcelas.some(p => !/ipva|licenciamento/i.test(p.descricao))) throw extratoInvalido();
            exercicios.push({ ano, parcelas });
        }
        const final = await lerCabecalho(page, placa, renavam);
        if (cabecalho.exercicios.join(',') !== final.exercicios.join(',') || cabecalho.consultadoEm !== final.consultadoEm) throw extratoInvalido();
        return { ...cabecalho, debitosIPVA: calcularGrupo(exercicios, 'IPVA', tabela), debitosLicenciamento: calcularGrupo(exercicios, 'Licenciamento', tabela) };
    } catch {
        throw extratoInvalido();
    }
}
