import { Request, Response } from 'express';
declare class Consulta {
    index: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    nacional: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    private executar;
}
export declare const consulta: Consulta;
export {};
