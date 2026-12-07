import type { EntradaConsultaPublica, DescreverErro } from './consultaMultasPublicas';
import type { OcorrenciaMulta } from './respostaDebitosMG';
type ResultadoFonte = {
    ocorrencias: OcorrenciaMulta[];
    quantidade: number;
    totalAPagarConhecido: number | null;
};
type FonteNacional = {
    fonte: string;
    uf: string;
    tipo: 'edital_historico' | 'consulta_orgao';
    cobertura: string;
    url: string;
    inicioAcervo?: string;
    consultar: (entrada: EntradaConsultaPublica) => Promise<ResultadoFonte>;
    descreverErro: DescreverErro;
};
export type ResumoFonteNacional = Omit<FonteNacional, 'consultar' | 'descreverErro'> & {
    status: 'consultada' | 'indisponivel';
    quantidade: number | null;
    totalAPagarConhecido: number | null;
    codigo?: string;
    periodoPublicacao?: {
        dataInicial: string;
        dataFinal: string;
    };
};
export declare const fontesNacionais: {
    consultar(entrada: EntradaConsultaPublica): Promise<{
        ocorrencias: OcorrenciaMulta[];
        resultadosPorFonte: ResumoFonteNacional[];
        fontesConsultadas: string[];
        falhas: string[];
    }>;
};
export {};
