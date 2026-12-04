import { Request, Response } from 'express';
export declare function descreverErroDerMG(error: unknown): {
    status: number;
    code: string;
    message: string;
    service_url?: string;
};
export declare function obterPlacaAnteriorConfirmada(resultado: {
    placa: string;
    renavam: string;
    autos: {
        placa: string;
    }[];
} | undefined, placa: string, renavam: string | undefined): string | undefined;
declare class DerMg {
    index: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    scrap(placa: string, renavam: string): Promise<{
        placa: string;
        renavam: string;
        fonte: string;
        cobertura: string;
        filtros: {
            consulta: string;
            periodo: string;
            pagamento: string;
        };
        autos: {
            situacao?: string | undefined;
            publicacao_penalidade?: string | undefined;
            publicacao_autuacao?: string | undefined;
            descricao: string;
            placa: string;
            valor: number;
            local: string;
            tipificacao?: string | undefined;
            numero_auto: string;
            data_infracao: string;
        }[];
    }>;
}
export declare const derMg: DerMg;
export {};
