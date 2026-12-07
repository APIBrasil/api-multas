import { dataValida } from './periodoDiarioMG';
import type { ResultadoFiscalMG } from './extratoSefMG';

export type OcorrenciaMulta = {
    dataHoraMulta: string | null;
    dataVencimento: string | null;
    descricao: string | null;
    fonte: string | null;
    identificador: string | null;
    linhaDigitavel: string | null;
    local: string | null;
    uf: string | null;
    valor: number | null;
    orgaoAutuador?: string | null;
    valorAPagar?: number | null;
};

type AutoDerMG = { numero_auto?: unknown; data_infracao?: unknown; descricao?: unknown; local?: unknown; uf?: unknown; valor?: unknown };
type MultaDetranMG = { descricao?: unknown; local?: unknown; uf?: unknown; valor?: unknown };
type PublicacaoDiarioMG = { aitsDetran?: readonly string[]; chassis?: readonly string[] };

function texto(valor: unknown): string | null {
    return typeof valor === 'string' && valor.trim() ? valor.trim() : null;
}

function valorInformado(valor: unknown): number | null {
    return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 ? valor : null;
}

function ufInformada(valor: unknown): string | null {
    const uf = texto(valor)?.toUpperCase();
    return uf && /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(uf) ? uf : null;
}

export function dataInformada(valor: unknown): string | null {
    const data = texto(valor);
    if (!data) return null;
    const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ]((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(data);
    const brasileira = /^(\d{2})\/(\d{2})\/(\d{4})(?:[, ]+((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d)?)?$/.exec(data);
    const normalizada = iso?.[1] || (brasileira ? `${brasileira[3]}-${brasileira[2]}-${brasileira[1]}` : null);
    if (!normalizada || !dataValida(normalizada)) return null;
    const hora = iso?.[2] || brasileira?.[4];
    return hora ? `${normalizada} ${hora}` : normalizada;
}

function ocorrencia(fonte: string): OcorrenciaMulta {
    return {
        dataHoraMulta: null, dataVencimento: null, descricao: null, fonte,
        identificador: null, linhaDigitavel: null, local: null, uf: null, valor: null,
    };
}

export function ocorrenciasDerMG(autos: readonly AutoDerMG[]): OcorrenciaMulta[] {
    return autos.map(auto => ({
        ...ocorrencia('DER-MG'),
        dataHoraMulta: dataInformada(auto.data_infracao),
        descricao: texto(auto.descricao),
        identificador: texto(auto.numero_auto),
        local: texto(auto.local),
        uf: ufInformada(auto.uf),
        valor: valorInformado(auto.valor),
    }));
}

export function ocorrenciasDetranMG(multas: readonly MultaDetranMG[]): OcorrenciaMulta[] {
    // O extrato atual expõe processo e sequência, sem identificar explicitamente o AIT.
    return multas.map(multa => ({
        ...ocorrencia('DETRAN-MG'),
        descricao: texto(multa.descricao),
        local: texto(multa.local),
        uf: ufInformada(multa.uf),
        valor: valorInformado(multa.valor),
    }));
}

export function ocorrenciasDiarioMG(publicacoes: readonly PublicacaoDiarioMG[]): OcorrenciaMulta[] {
    const ocorrencias = new Map<string, OcorrenciaMulta>();
    for (const publicacao of publicacoes) {
        for (const ait of publicacao.aitsDetran || []) {
            const identificador = texto(ait);
            if (!identificador) continue;
            const chave = identificador.toUpperCase();
            if (!ocorrencias.has(chave)) ocorrencias.set(chave, { ...ocorrencia('DETRAN-MG'), identificador });
        }
    }
    return [...ocorrencias.values()];
}

function somarValoresConhecidos(valores: readonly (number | null)[]): number | null {
    const conhecidos = valores.filter((valor): valor is number => valor !== null);
    if (!conhecidos.length) return null;
    const centavos = conhecidos.reduce((total, valor) => total + Math.round(valor * 100), 0);
    return Number.isSafeInteger(centavos) ? centavos / 100 : null;
}

function incluirTotalConhecido(grupo: ResultadoFiscalMG['debitosIPVA']) {
    // Ocorrências fiscais já representam cobranças confirmadas; um exercício desconhecido não apaga essa soma.
    const totalDebitoConhecido = grupo.totalDebito ?? somarValoresConhecidos(grupo.ocorrencia?.map(item => item.valor) ?? []);
    return { ...grupo, totalDebitoConhecido };
}

export function montarDadosDebitosMG(
    placa: string, renavam: string | null, ocorrencias: OcorrenciaMulta[] | null, publicacoes: readonly PublicacaoDiarioMG[] = [],
    fiscal: ResultadoFiscalMG | null = null,
) {
    const chassis = new Set(publicacoes.flatMap(publicacao => publicacao.chassis ?? []));
    const chassi = chassis.size === 1 ? [...chassis][0] : null;
    const debitosIPVA = incluirTotalConhecido(fiscal?.debitosIPVA ?? { ocorrencia: null, totalDebito: null });
    const debitosLicenciamento = incluirTotalConhecido(fiscal?.debitosLicenciamento ?? { ocorrencia: null, totalDebito: null });
    // A orquestração já concilia os autos; valor nominal não comprova cobrança atual.
    const totalMultasConhecido = ocorrencias?.length === 0 ? 0 :
        somarValoresConhecidos(ocorrencias?.map(item => valorInformado(item.valorAPagar)) ?? []);
    const totalDebitoConhecido = somarValoresConhecidos([
        debitosIPVA.totalDebitoConhecido, debitosLicenciamento.totalDebitoConhecido, totalMultasConhecido,
    ]);
    return {
        dadosDoVeiculo: { chassi, placa, renavam, totalDebito: null, totalDebitoConhecido },
        debitosDPVAT: { ocorrencia: null, totalDebito: null },
        debitosIPVA,
        debitosLicenciamento,
        debitosMultas: { ocorrencia: ocorrencias, quantidade: ocorrencias?.length ?? null, totalDebito: null, totalDebitoConhecido: totalMultasConhecido },
        outrosDebitos: { ocorrencia: null, totalDebito: null },
        pdf: null,
        restricoes: null,
    };
}
