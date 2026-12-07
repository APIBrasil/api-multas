import { derMg, descreverErroDerMG, obterPlacaAnteriorConfirmada } from '../controllers/DERMGController';
import { diarioMg, descreverErroDiarioMG, prepararConsultaDiarioMG } from '../controllers/DiarioMGController';
import { mg, descreverErroDetranMG } from '../controllers/MGController';
import { editaisDerMG, descreverErroEditaisDerMG } from './editaisDerMG';
import { diarioUberlandia, descreverErroDiarioUberlandia, fonteSettranUberlandia } from './diarioUberlandia';
import { situacaoMultaUberlandia } from './situacaoMultaUberlandia';
import { acervoUberlandia, descreverErroAcervoUberlandia } from './acervoUberlandia';
import { diarioMunicipalAMM, descreverErroDiarioMunicipalAMM } from './diarioMunicipalAMM';
import { editaisSantos, descreverErroEditaisSantos } from './editaisSantos';
import { multasDetranCE, descreverErroMultasDetranCE } from './multasDetranCE';
import { fontesNacionais } from './consultaFontesNacionais';
import type { PerfilConsultaPublica } from './chaveConsultaPublica';
import { consultarFiscalMG, validarValidadeFiscal } from './consultaFiscalMG';
import { gerarRelatorioPdf } from './relatorioConsultaPdf';
import { publicarRelatorioPdf } from './armazenamentoRelatoriosPdf';
import {
    montarDadosDebitosMG, OcorrenciaMulta, ocorrenciasDerMG, ocorrenciasDetranMG, ocorrenciasDiarioMG,
} from './respostaDebitosMG';

export type DescreverErro = (erro: unknown) => { status: number; code: string; message: string; service_url?: string };
export type EntradaConsultaPublica = {
    placa: string;
    renavam?: string;
    dataInicial: string;
    dataFinal: string;
    incluirPagas: boolean;
};
type DiagnosticoConsulta = { falhas: Set<string>; fontesConsultadas: Set<string> };

export class ErroRelatorioPdf extends Error {
    readonly code = 'PDF_GENERATION_FAILED';

    constructor() {
        super('Não foi possível gerar o relatório PDF. Tente novamente.');
    }
}

export function prepararConsultaMultasPublicas(
    entrada: unknown, exigirRenavam = false,
): { consulta: EntradaConsultaPublica } | { mensagem: string } {
    const periodo = prepararConsultaDiarioMG(entrada);
    if (!periodo) return { mensagem: 'Confira a placa, o ano de fabricação e as datas do período.' };
    const { renavam, incluirPagas, fonte } = entrada as Record<string, unknown>;
    if (incluirPagas !== undefined && typeof incluirPagas !== 'boolean') {
        return { mensagem: 'Informe incluirPagas como verdadeiro ou falso.' };
    }
    if ((exigirRenavam || renavam !== undefined) && (typeof renavam !== 'string' || !/^\d{9,11}$/.test(renavam))) {
        return { mensagem: 'Informe o Renavam como texto com 9 a 11 dígitos.' };
    }
    if (fonte !== undefined && fonte !== 'todas') return { mensagem: 'A consulta pública reúne as fontes disponíveis; use fonte="todas" ou omita esse campo.' };
    return { consulta: { ...periodo, renavam: typeof renavam === 'string' ? renavam.padStart(11, '0') : undefined, incluirPagas: incluirPagas === true } };
}

async function consultarFonte<T>(fonte: string, buscar: () => Promise<T>, descrever: DescreverErro, diagnostico: DiagnosticoConsulta) {
    diagnostico.fontesConsultadas.add(fonte);
    try {
        return await buscar();
    } catch (erro) {
        const { code, status } = descrever(erro);
        diagnostico.falhas.add(code);
        console.warn('Consulta de multas públicas:', code, status);
        return undefined;
    }
}

function consultarDiarios(placa: string, dataInicial: string, dataFinal: string, diagnostico: DiagnosticoConsulta) {
    return Promise.all([
        consultarFonte('DIARIO-MG', () => diarioMg.scrap(placa, dataInicial, dataFinal), descreverErroDiarioMG, diagnostico),
        consultarFonte('UBERLANDIA-DIARIO', () => diarioUberlandia.consultar(placa), descreverErroDiarioUberlandia, diagnostico),
        consultarFonte('AMM-MG', () => diarioMunicipalAMM.consultar(placa, dataInicial, dataFinal), descreverErroDiarioMunicipalAMM, diagnostico),
        consultarFonte('UBERLANDIA-ACERVO', () => acervoUberlandia.consultar(placa, dataInicial, dataFinal), descreverErroAcervoUberlandia, diagnostico),
        consultarFonte('CET-SANTOS', () => editaisSantos.consultar(placa, dataInicial, dataFinal), descreverErroEditaisSantos, diagnostico),
    ]);
}

// Prefeitura de Uberlândia: Portaria Senatran 354/2022, Anexo V, p. 90.
// https://www.gov.br/transportes/pt-br/assuntos/transito/arquivos-senatran/portarias/2022/Portaria3542022AnexoN.pdf
const orgaoSettranUberlandia = '254030';

function identificarOrgaoAutuador(ocorrencia: OcorrenciaMulta) {
    const informado = ocorrencia.orgaoAutuador;
    if (informado && /^\d{1,6}$/.test(informado)) return informado.padStart(6, '0');
    const nome = ocorrencia.fonte?.trim().toUpperCase();
    if (/^(?:113200|DER[ /-]+MG)$/.test(nome ?? '')) return '113200';
    if (/^(?:113100|DETRAN[ /-]+MG)$/.test(nome ?? '')) return '113100';
    if (nome === fonteSettranUberlandia.toUpperCase()) return orgaoSettranUberlandia;
    return nome;
}

function unirOcorrencias(ocorrencias: OcorrenciaMulta[]) {
    const unicas: OcorrenciaMulta[] = [];
    const porAuto = new Map<string, OcorrenciaMulta>();
    const saldosDivergentes = new Set<string>();
    for (const ocorrencia of ocorrencias) {
        const { fonte, identificador } = ocorrencia;
        // O número do auto é atribuído pelo órgão. Autos sem órgão identificado podem coincidir.
        if (!fonte || !identificador) {
            unicas.push(ocorrencia);
            continue;
        }
        const orgao = identificarOrgaoAutuador(ocorrencia);
        const chave = JSON.stringify([orgao, identificador.trim().toUpperCase()]);
        const existente = porAuto.get(chave);
        if (!existente) {
            porAuto.set(chave, ocorrencia);
            unicas.push(ocorrencia);
        } else {
            if (existente.valorAPagar != null && ocorrencia.valorAPagar != null && existente.valorAPagar !== ocorrencia.valorAPagar) {
                // Um auto com valores atuais divergentes não tem saldo conciliado para entrar na soma.
                saldosDivergentes.add(chave);
                existente.valorAPagar = null;
            }
            if (existente.dataHoraMulta?.length === 10 && ocorrencia.dataHoraMulta?.startsWith(existente.dataHoraMulta + ' ')) {
                existente.dataHoraMulta = ocorrencia.dataHoraMulta;
            }
            for (const campo of Object.keys(ocorrencia) as (keyof OcorrenciaMulta)[]) {
                if (campo === 'valorAPagar' && saldosDivergentes.has(chave)) continue;
                if (existente[campo] == null && ocorrencia[campo] != null) {
                    Object.assign(existente, { [campo]: ocorrencia[campo] });
                }
            }
        }
    }
    return unicas;
}

async function conferirAutosMunicipais(autos: OcorrenciaMulta[], placa: string, renavam: string | undefined, incluirPagas: boolean, diagnostico: DiagnosticoConsulta) {
    if (!renavam) return autos;
    const resultado: (OcorrenciaMulta | null)[] = [...autos];
    const municipais = autos.map((auto, posicao) => ({ auto, posicao }))
        .filter(({ auto }) => identificarOrgaoAutuador(auto) === orgaoSettranUberlandia && auto.identificador);
    for (let i = 0; i < municipais.length; i += 2) {
        await Promise.all(municipais.slice(i, i + 2).map(async ({ auto, posicao }) => {
            diagnostico.fontesConsultadas.add('UBERLANDIA-SITUACAO');
            try {
                const detalhe = await situacaoMultaUberlandia.consultar(placa, renavam, auto.identificador!);
                if (detalhe.situacao === 'paga' && !incluirPagas) {
                    resultado[posicao] = null;
                } else {
                    const conciliada = unirOcorrencias([detalhe.ocorrencia, auto])[0];
                    // O histórico pago não pode herdar de outra fonte uma cobrança contraditória.
                    resultado[posicao] = detalhe.situacao === 'paga' ? { ...conciliada, valorAPagar: null } : conciliada;
                }
            } catch {
                // O edital ainda comprova o AIT se o município não disponibilizar sua situação.
                diagnostico.falhas.add('UBERLANDIA_SITUACAO_UNAVAILABLE');
                console.warn('Consulta de multas públicas: UBERLANDIA_SITUACAO_UNAVAILABLE');
            }
        }));
    }
    return resultado.filter((auto): auto is OcorrenciaMulta => auto !== null);
}

export async function consultarMultasPublicas(
    entrada: EntradaConsultaPublica,
    consultarDetran: typeof mg.scrap = (placa, renavam) => mg.scrap(placa, renavam),
    descreverDetran: DescreverErro = descreverErroDetranMG,
    perfil: PerfilConsultaPublica = 'publica',
) {
    const { placa, renavam, dataInicial, dataFinal, incluirPagas } = entrada;
    const diagnostico: DiagnosticoConsulta = { falhas: new Set(), fontesConsultadas: new Set() };
    const consultarFiscal = () => {
        if (renavam) diagnostico.fontesConsultadas.add('SEF-MG');
        return consultarFiscalMG(placa, renavam);
    };
    const [der, detran, diarios, consultaFiscal, ceara, nacionais] = await Promise.all([
        renavam ? consultarFonte('DER-MG', () => derMg.scrap(placa, renavam), descreverErroDerMG, diagnostico) : undefined,
        renavam && perfil === 'publica' ? consultarFonte('DETRAN-MG', () => consultarDetran(placa, renavam), descreverDetran, diagnostico) : undefined,
        consultarDiarios(placa, dataInicial, dataFinal, diagnostico),
        consultarFiscal(),
        renavam ? consultarFonte('DETRAN-CE', () => multasDetranCE.consultar(placa, renavam), descreverErroMultasDetranCE, diagnostico) : undefined,
        perfil === 'nacional' ? fontesNacionais.consultar(entrada) : undefined,
    ]);
    for (const fonte of nacionais?.fontesConsultadas ?? []) diagnostico.fontesConsultadas.add(fonte);
    for (const falha of nacionais?.falhas ?? []) diagnostico.falhas.add(falha);
    const [diario, uberlandia, amm, acervo, santos] = diarios;
    const placaAnterior = obterPlacaAnteriorConfirmada(der, placa, renavam);
    const [diarioAnterior, uberlandiaAnterior, ammAnterior, acervoAnterior, santosAnterior] = placaAnterior
        ? await consultarDiarios(placaAnterior, dataInicial, dataFinal, diagnostico) : [];
    const editais = der?.autos.length ? undefined : await consultarFonte(
        'DER-MG-EDITAIS', () => editaisDerMG.consultar(placa), descreverErroEditaisDerMG, diagnostico,
    );
    const publicacoes = [...(diario?.publicacoes ?? []), ...(diarioAnterior?.publicacoes ?? [])];
    const autos = unirOcorrencias([
        ...(ceara?.ocorrencias ?? []),
        ...(nacionais?.ocorrencias ?? []),
        ...ocorrenciasDerMG(der?.autos ?? []),
        ...ocorrenciasDetranMG(detran?.multas ?? []),
        ...ocorrenciasDiarioMG(publicacoes),
        ...(uberlandia ?? []),
        ...(uberlandiaAnterior ?? []),
        ...(acervo ?? []),
        ...(acervoAnterior ?? []),
        ...(amm ?? []),
        ...(ammAnterior ?? []),
        ...(santos ?? []),
        ...(santosAnterior ?? []),
        ...(editais?.ocorrencias ?? []),
    ]);
    const ocorrencias = await conferirAutosMunicipais(autos, placa, renavam, incluirPagas, diagnostico);
    const lista = ocorrencias.length || detran ? ocorrencias : null;
    // A ausência no CE é restrita a essa fonte; sozinha não resolve a consulta agregada.
    const resultadosPorFonte = [...(ceara ? [{
        fonte: ceara.fonte, quantidade: ceara.quantidade,
        totalAPagarConhecido: ceara.totalAPagarConhecido, abrangencia: 'fonte_consultada',
    }] : []), ...(nacionais?.resultadosPorFonte ?? [])];
    const fiscal = validarValidadeFiscal(consultaFiscal);
    const data = montarDadosDebitosMG(placa, renavam ?? null, lista, publicacoes, fiscal.resultado);
    // Buscas vazias em acervos parciais não confirmam a ausência de débitos do veículo.
    const temDados = lista !== null || data.dadosDoVeiculo.chassi !== null ||
        [data.debitosIPVA, data.debitosLicenciamento].some(debito =>
            debito.totalDebito !== null || (debito.ocorrencia?.length ?? 0) > 0);
    if (fiscal.status.startsWith('MG_SEF_')) diagnostico.falhas.add(fiscal.status);
    const fontesConsultadas = [...diagnostico.fontesConsultadas].sort();
    let pdf: string;
    try {
        const arquivo = await gerarRelatorioPdf(data, {
            geradoEm: new Date(), dataInicial, dataFinal,
            status: temDados ? 'parcial' : 'inconclusiva',
            fontesConsultadas, fontesIndisponiveis: [...diagnostico.falhas].sort(),
            fiscal: {
                status: fiscal.status,
                exercicios: fiscal.resultado?.exercicios,
                consultadoEm: fiscal.resultado?.consultadoEm ?? undefined,
            },
        });
        pdf = await publicarRelatorioPdf(arquivo);
    } catch {
        // Falha do relatório é do servidor, não uma indisponibilidade de fonte nem uma consulta bem-sucedida sem PDF.
        throw new ErroRelatorioPdf();
    }
    return {
        data: { ...data, pdf },
        fiscal, falhas: diagnostico.falhas, temDados, fontesConsultadas, resultadosPorFonte,
    };
}

export function consultarMultasNacionais(entrada: EntradaConsultaPublica) {
    return consultarMultasPublicas(entrada, undefined, undefined, 'nacional');
}
