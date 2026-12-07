import { mg } from '../controllers/MGController';
import type { PerfilConsultaPublica } from './chaveConsultaPublica';
import { OcorrenciaMulta } from './respostaDebitosMG';
export type DescreverErro = (erro: unknown) => {
    status: number;
    code: string;
    message: string;
    service_url?: string;
};
export type EntradaConsultaPublica = {
    placa: string;
    renavam?: string;
    dataInicial: string;
    dataFinal: string;
    incluirPagas: boolean;
};
export declare class ErroRelatorioPdf extends Error {
    readonly code = "PDF_GENERATION_FAILED";
    constructor();
}
export declare function prepararConsultaMultasPublicas(entrada: unknown, exigirRenavam?: boolean): {
    consulta: EntradaConsultaPublica;
} | {
    mensagem: string;
};
export declare function consultarMultasPublicas(entrada: EntradaConsultaPublica, consultarDetran?: typeof mg.scrap, descreverDetran?: DescreverErro, perfil?: PerfilConsultaPublica): Promise<{
    data: {
        pdf: string;
        dadosDoVeiculo: {
            chassi: string | null;
            placa: string;
            renavam: string | null;
            totalDebito: null;
            totalDebitoConhecido: number | null;
        };
        debitosDPVAT: {
            ocorrencia: null;
            totalDebito: null;
        };
        debitosIPVA: {
            totalDebitoConhecido: number | null;
            ocorrencia: {
                exercicio: number;
                descricao: string;
                valor: number;
            }[] | null;
            totalDebito: number | null;
        };
        debitosLicenciamento: {
            totalDebitoConhecido: number | null;
            ocorrencia: {
                exercicio: number;
                descricao: string;
                valor: number;
            }[] | null;
            totalDebito: number | null;
        };
        debitosMultas: {
            ocorrencia: OcorrenciaMulta[] | null;
            quantidade: number | null;
            totalDebito: null;
            totalDebitoConhecido: number | null;
        };
        outrosDebitos: {
            ocorrencia: null;
            totalDebito: null;
        };
        restricoes: null;
    };
    fiscal: import("./consultaFiscalMG").RespostaFiscalMG;
    falhas: Set<string>;
    temDados: boolean;
    fontesConsultadas: string[];
    resultadosPorFonte: (import("./consultaFontesNacionais").ResumoFonteNacional | {
        fonte: "DETRAN-CE";
        quantidade: number;
        totalAPagarConhecido: number | null;
        abrangencia: string;
    })[];
}>;
export declare function consultarMultasNacionais(entrada: EntradaConsultaPublica): Promise<{
    data: {
        pdf: string;
        dadosDoVeiculo: {
            chassi: string | null;
            placa: string;
            renavam: string | null;
            totalDebito: null;
            totalDebitoConhecido: number | null;
        };
        debitosDPVAT: {
            ocorrencia: null;
            totalDebito: null;
        };
        debitosIPVA: {
            totalDebitoConhecido: number | null;
            ocorrencia: {
                exercicio: number;
                descricao: string;
                valor: number;
            }[] | null;
            totalDebito: number | null;
        };
        debitosLicenciamento: {
            totalDebitoConhecido: number | null;
            ocorrencia: {
                exercicio: number;
                descricao: string;
                valor: number;
            }[] | null;
            totalDebito: number | null;
        };
        debitosMultas: {
            ocorrencia: OcorrenciaMulta[] | null;
            quantidade: number | null;
            totalDebito: null;
            totalDebitoConhecido: number | null;
        };
        outrosDebitos: {
            ocorrencia: null;
            totalDebito: null;
        };
        restricoes: null;
    };
    fiscal: import("./consultaFiscalMG").RespostaFiscalMG;
    falhas: Set<string>;
    temDados: boolean;
    fontesConsultadas: string[];
    resultadosPorFonte: (import("./consultaFontesNacionais").ResumoFonteNacional | {
        fonte: "DETRAN-CE";
        quantidade: number;
        totalAPagarConhecido: number | null;
        abrangencia: string;
    })[];
}>;
