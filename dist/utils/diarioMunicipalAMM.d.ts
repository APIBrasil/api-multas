import { OcorrenciaMulta } from './respostaDebitosMG';
export declare function descreverErroDiarioMunicipalAMM(error: unknown): {
    status: number;
    code: string;
    message: string;
    service_url?: string;
};
declare class DiarioMunicipalAMM {
    consultar(entrada: string, dataInicial: string, dataFinal: string): Promise<OcorrenciaMulta[]>;
}
export declare const diarioMunicipalAMM: DiarioMunicipalAMM;
export {};
