import { Request, Response } from 'express';
import type { mg } from './MGController';
import { DescreverErro } from '../utils/consultaMultasPublicas';
export declare function consultarMultasMG(req: Request, res: Response, consultarDetran: typeof mg.scrap, descreverDetran: DescreverErro): Promise<Response<any, Record<string, any>>>;
