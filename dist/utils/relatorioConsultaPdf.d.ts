/// <reference types="node" />
import type { montarDadosDebitosMG } from './respostaDebitosMG';
type DadosRelatorio = Omit<ReturnType<typeof montarDadosDebitosMG>, 'pdf'>;
export type ContextoRelatorio = {
    geradoEm: Date;
    dataInicial: string;
    dataFinal: string;
    status: 'parcial' | 'inconclusiva';
    fontesConsultadas: string[];
    fontesIndisponiveis: string[];
    fiscal: {
        status: string;
        exercicios?: number[];
        consultadoEm?: string;
    };
};
export declare function gerarRelatorioPdf(dados: DadosRelatorio, contexto: ContextoRelatorio): Promise<Buffer>;
export {};
