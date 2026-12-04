import { OcorrenciaMulta } from './respostaDebitosMG';
type Situacao = 'paga' | 'em_aberto' | 'desconhecida';
export type ResultadoSituacaoMultaUberlandia = {
    situacao: Situacao;
    ocorrencia: OcorrenciaMulta;
};
export declare function descreverErroSituacaoMultaUberlandia(error: unknown): {
    status: number;
    code: string;
    message: string;
};
declare class SituacaoMultaUberlandia {
    consultar(entradaPlaca: string, renavam: string, entradaAit: string): Promise<ResultadoSituacaoMultaUberlandia>;
}
export declare const situacaoMultaUberlandia: SituacaoMultaUberlandia;
export {};
