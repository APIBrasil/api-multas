import type { PaginaExtratoSefMG } from './paginaExtratoSefMG';
type OcorrenciaFiscal = {
    exercicio: number;
    descricao: string;
    valor: number;
};
type GrupoFiscal = {
    ocorrencia: OcorrenciaFiscal[] | null;
    totalDebito: number | null;
};
export type ResultadoFiscalMG = {
    exercicios: number[];
    consultadoEm: string | null;
    debitosIPVA: GrupoFiscal;
    debitosLicenciamento: GrupoFiscal;
};
export declare function lerExtratoSefMG(page: PaginaExtratoSefMG, placa: string, renavam: string): Promise<ResultadoFiscalMG>;
export {};
