import { Request, Response } from 'express';
declare class Consulta {
    index: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
}
export declare const consulta: Consulta;
export {};
