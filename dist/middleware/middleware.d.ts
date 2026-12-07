import { Request, Response, NextFunction } from 'express';
export declare const authenticate: (req: Request, res: Response, next: NextFunction) => Response<any, Record<string, any>> | undefined;
declare const generic: (req: Request, res: Response, next: NextFunction) => Response<any, Record<string, any>> | undefined;
export declare const validateMG: (req: Request, res: Response, next: NextFunction) => Response<any, Record<string, any>> | undefined;
export default generic;
