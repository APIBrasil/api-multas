import { OcorrenciaMulta } from './respostaDebitosMG';
export declare const fonteSettranUberlandia = "SETTRAN-Uberl\u00E2ndia";
export declare function descreverErroDiarioUberlandia(error: unknown): {
    status: number;
    code: string;
    message: string;
};
export declare const diarioUberlandia: {
    consultar(entrada: string): Promise<OcorrenciaMulta[]>;
};
