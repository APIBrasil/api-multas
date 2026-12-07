import { sefMG } from './consultaSefMG';
import type { ResultadoFiscalMG } from './extratoSefMG';
type StatusFiscalMG = 'ok' | 'parcial' | 'cache' | 'renavam_necessario' | 'MG_SEF_VERIFICACAO' | 'MG_SEF_INDISPONIVEL' | 'MG_SEF_EXTRATO_INVALIDO' | 'MG_SEF_EXTRATO_EXPIRADO';
export type RespostaFiscalMG = {
    resultado: ResultadoFiscalMG | null;
    status: StatusFiscalMG;
};
export declare function validarValidadeFiscal(resposta: RespostaFiscalMG, agora?: number): RespostaFiscalMG;
export declare function criarConsultaFiscalMG(consultar?: typeof sefMG.consultar, agora?: () => number): (placa: string, renavam?: string) => Promise<RespostaFiscalMG>;
export declare const consultarFiscalMG: (placa: string, renavam?: string) => Promise<RespostaFiscalMG>;
export {};
