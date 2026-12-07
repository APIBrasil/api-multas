import { OcorrenciaMulta } from './respostaDebitosMG';
declare const fonte: "DER-PE-EDITAIS";
type Resultado = {
    fonte: typeof fonte;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: null;
};
export declare function descreverErroEditaisDerPE(erro: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class EditaisDerPE {
    /** A consulta é um recorte por publicação; autuação e penalidade não são cobranças independentes. */
    consultar(entrada: string, dataInicial: string, dataFinal: string): Promise<Resultado>;
}
export declare const editaisDerPE: EditaisDerPE;
export {};
