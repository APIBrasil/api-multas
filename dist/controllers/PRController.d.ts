import { Request, Response } from 'express';
export declare function descreverErroDetranPR(erro: unknown): {
    service_url?: string | undefined;
    status: number;
    code: string;
    message: string;
};
declare class Pr {
    index: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    scrap: (entrada: string) => Promise<unknown>;
}
export declare const pr: Pr;
export {};
