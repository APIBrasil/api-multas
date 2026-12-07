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
type AutoDerMG = {
    numero_auto?: unknown;
    data_infracao?: unknown;
    descricao?: unknown;
    local?: unknown;
    uf?: unknown;
    valor?: unknown;
};
type MultaDetranMG = {
    descricao?: unknown;
    local?: unknown;
    uf?: unknown;
    valor?: unknown;
};
type PublicacaoDiarioMG = {
    aitsDetran?: readonly string[];
    chassis?: readonly string[];
};
export declare function dataInformada(valor: unknown): string | null;
export declare function ocorrenciasDerMG(autos: readonly AutoDerMG[]): OcorrenciaMulta[];
export declare function ocorrenciasDetranMG(multas: readonly MultaDetranMG[]): OcorrenciaMulta[];
export declare function ocorrenciasDiarioMG(publicacoes: readonly PublicacaoDiarioMG[]): OcorrenciaMulta[];
export declare function montarDadosDebitosMG(placa: string, renavam: string | null, ocorrencias: OcorrenciaMulta[] | null, publicacoes?: readonly PublicacaoDiarioMG[], fiscal?: ResultadoFiscalMG | null): {
    dadosDoVeiculo: {
        chassi: string | null;
        placa: string;
        renavam: string | null;
        totalDebito: null;
        totalDebitoConhecido: number | null;
    };
    debitosDPVAT: {
        ocorrencia: null;
        totalDebito: null;
    };
    debitosIPVA: {
        totalDebitoConhecido: number | null;
        ocorrencia: {
            exercicio: number;
            descricao: string;
            valor: number;
        }[] | null;
        totalDebito: number | null;
    };
    debitosLicenciamento: {
        totalDebitoConhecido: number | null;
        ocorrencia: {
            exercicio: number;
            descricao: string;
            valor: number;
        }[] | null;
        totalDebito: number | null;
    };
    debitosMultas: {
        ocorrencia: OcorrenciaMulta[] | null;
        quantidade: number | null;
        totalDebito: null;
        totalDebitoConhecido: number | null;
    };
    outrosDebitos: {
        ocorrencia: null;
        totalDebito: null;
    };
    pdf: null;
    restricoes: null;
};
export {};
