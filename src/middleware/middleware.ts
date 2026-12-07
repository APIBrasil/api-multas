import { Request, Response, NextFunction } from 'express';

export const authenticate = (req: Request, res: Response, next: NextFunction) => {
    if(!req.headers.token) {
        return res.status(401).json({ message: 'Token is required' });
    }

    if (process.env.TOKEN !== req.headers.token) {
        return res.status(401).json({ message: 'Token is not valid' });
    }

    next();

}

const generic = (req: Request, res: Response, next: NextFunction) => {
    if (!req.body?.placa || !req.body?.renavam) {
        return res.status(400).json({ message: 'Placa and Renavam are required' });
    }
    return authenticate(req, res, next);
}

export const validateMG = (req: Request, res: Response, next: NextFunction) => {
    const fonte = req.body?.fonte;
    if (fonte === 'diario' || (req.body?.placa && (fonte === undefined || fonte === 'todas'))) {
        return authenticate(req, res, next);
    }
    return generic(req, res, next);
}

export default generic;
