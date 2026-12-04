import type { OcorrenciaMulta } from './respostaDebitosMG';
export declare function descreverErroAcervoUberlandia(): {
    code: string;
    status: number;
    message: string;
};
export declare const acervoUberlandia: {
    consultar(placa: string, dataInicial: string, dataFinal: string): Promise<OcorrenciaMulta[]>;
};
