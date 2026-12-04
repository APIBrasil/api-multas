import { Request, Response } from 'express';
import type { mg } from './MGController';
type DescreverErro = (erro: unknown) => {
    status: number;
    code: string;
    message: string;
    service_url?: string;
};
export declare function consultarMultasMG(req: Request, res: Response, consultarDetran: typeof mg.scrap, descreverDetran: DescreverErro): Promise<Response<any, Record<string, any>>>;
export {};
