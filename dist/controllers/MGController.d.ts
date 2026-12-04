import { Request, Response } from 'express';
export declare function descreverErroDetranMG(error: unknown): {
    status: number;
    code: string;
    message: string;
    service_url?: string;
};
declare class Mg {
    index: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    scrap(placa: string, renavam: string): Promise<{
        placa: string;
        renavam: string;
        multas: {
            sequencia: string;
            processo: string;
            descricao: string;
            local: string;
            valor: number;
        }[] | readonly [];
    }>;
}
export declare const mg: Mg;
export {};
