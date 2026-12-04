import { dataValida } from './periodoDiarioMG';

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

export function montarDadosDebitosMG(
    placa: string, renavam: string | null, ocorrencias: OcorrenciaMulta[] | null, publicacoes: readonly PublicacaoDiarioMG[] = [],
) {
    const chassis = new Set(publicacoes.flatMap(publicacao => publicacao.chassis ?? []));
    const chassi = chassis.size === 1 ? [...chassis][0] : null;
    return {
        dadosDoVeiculo: { chassi, placa, renavam, totalDebito: null },
        debitosDPVAT: { ocorrencia: null, totalDebito: null },
        debitosIPVA: { ocorrencia: null, totalDebito: null },
        debitosLicenciamento: { ocorrencia: null, totalDebito: null },
        debitosMultas: { ocorrencia: ocorrencias, quantidade: ocorrencias?.length ?? null, totalDebito: null },
        outrosDebitos: { ocorrencia: null, totalDebito: null },
        pdf: null,
        restricoes: null,
    };
}
