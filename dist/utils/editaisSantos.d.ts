import { OcorrenciaMulta } from './respostaDebitosMG';
export declare const fonteEditaisSantos = "CET-SANTOS";
export declare function descreverErroEditaisSantos(erro: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class EditaisSantos {
    consultar(entrada: string, dataInicial: string, dataFinal: string): Promise<OcorrenciaMulta[]>;
}
export declare const editaisSantos: EditaisSantos;
export {};
