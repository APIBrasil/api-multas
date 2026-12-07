import { OcorrenciaMulta } from './respostaDebitosMG';
export declare const fonteMultasSieSC = "SIE-SC";
export type ResultadoMultasSieSC = {
    fonte: typeof fonteMultasSieSC;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: null;
};
export declare function descreverErroMultasSieSC(erro: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class MultasSieSC {
    consultar(entrada: string, renavam: string): Promise<ResultadoMultasSieSC>;
}
export declare const multasSieSC: MultasSieSC;
export {};
