import { OcorrenciaMulta } from './respostaDebitosMG';
export declare const fonteMultasImmuManaus = "IMMU-MANAUS";
export type ResultadoMultasImmuManaus = {
    fonte: typeof fonteMultasImmuManaus;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: null;
};
export declare function descreverErroMultasImmuManaus(erro: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class MultasImmuManaus {
    consultar(entrada: string, renavam: string): Promise<ResultadoMultasImmuManaus>;
}
export declare const multasImmuManaus: MultasImmuManaus;
export {};
