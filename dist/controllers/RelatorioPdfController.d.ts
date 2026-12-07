import { Request, Response } from 'express';
declare class RelatorioPdf {
    index: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
}
export declare const relatorioPdf: RelatorioPdf;
export {};
