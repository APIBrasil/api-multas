import { Request, Response } from 'express';
export declare function descreverErroDiarioMG(error: unknown): {
    status: number;
    code: string;
    message: string;
    service_url?: string;
};
export declare function prepararConsultaDiarioMG(entrada: unknown): {
    placa: string;
    dataInicial: string;
    dataFinal: string;
} | undefined;
type Publication = {
    data: string;
    caderno: string;
    pagina: number;
    url?: string;
};
declare class DiarioMg {
    index: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    scrap(plate: string, from: string, to: string): Promise<{
        placa: string;
        fonte: string;
        cobertura: string;
        filtros: {
            dataInicial: string;
            dataFinal: string;
            caderno: string;
            termos: string[];
        };
        publicacoes: (Publication & {
            aitsDetran?: string[] | undefined;
            chassis?: string[] | undefined;
        })[];
        parcial: boolean;
        paginacao: {
            paginasPorGrafia: Record<string, number>;
            tamanhoPagina: number;
        };
        urlsConsultadas: string[];
    }>;
}
export declare const diarioMg: DiarioMg;
export {};
