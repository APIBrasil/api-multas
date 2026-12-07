import { OcorrenciaMulta } from './respostaDebitosMG';
export declare const fonteEditaisDerES = "DER-ES-EDITAIS";
export type ResultadoEditaisDerES = {
    fonte: typeof fonteEditaisDerES;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: null;
};
export declare function descreverErroEditaisDerES(erro: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class EditaisDerES {
    /** O período seleciona publicações de editais; a data e o valor do auto não representam cobrança atual. */
    consultar(entrada: string, dataInicial: string, dataFinal: string): Promise<ResultadoEditaisDerES>;
}
export declare const editaisDerES: EditaisDerES;
export {};
