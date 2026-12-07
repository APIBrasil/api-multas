import { OcorrenciaMulta } from './respostaDebitosMG';
export declare const fonteMultasDetranCE = "DETRAN-CE";
export type ResultadoMultasDetranCE = {
    fonte: typeof fonteMultasDetranCE;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: number | null;
};
export declare function descreverErroMultasDetranCE(erro: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class MultasDetranCE {
    consultar(entrada: string, renavam: string): Promise<ResultadoMultasDetranCE>;
}
export declare const multasDetranCE: MultasDetranCE;
export {};
