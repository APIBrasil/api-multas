import type { OcorrenciaMulta } from './respostaDebitosMG';
export declare const fonteMultasSitBA = "SIT-BA";
export type ResultadoMultasSitBA = {
    fonte: typeof fonteMultasSitBA;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: number | null;
};
export declare function descreverErroMultasSitBA(erro: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class MultasSitBA {
    consultar(entrada: string, renavam: string): Promise<ResultadoMultasSitBA>;
}
export declare const multasSitBA: MultasSitBA;
export {};
