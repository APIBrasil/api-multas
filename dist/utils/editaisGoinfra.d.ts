import { OcorrenciaMulta } from './respostaDebitosMG';
declare const fonte: "GOINFRA-EDITAIS";
type Resultado = {
    fonte: typeof fonte;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: null;
};
export declare function descreverErroEditaisGoinfra(erro: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class EditaisGoinfra {
    consultar(entrada: string, dataInicial: string, dataFinal: string): Promise<Resultado>;
}
export declare const editaisGoinfra: EditaisGoinfra;
export {};
