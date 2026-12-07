import { OcorrenciaMulta } from './respostaDebitosMG';
declare const fonte: "DOM-BOA-VISTA";
type Resultado = {
    fonte: typeof fonte;
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: null;
};
export declare function descreverErroDiarioBoaVista(erro: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class DiarioBoaVista {
    consultar(entrada: string, dataInicial: string, dataFinal: string): Promise<Resultado>;
}
export declare const diarioBoaVista: DiarioBoaVista;
export {};
