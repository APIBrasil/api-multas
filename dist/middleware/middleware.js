"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateMG = void 0;
const authenticate = (req, res, next) => {
    if (!req.headers.token) {
        return res.status(401).json({ message: 'Token is required' });
    }
    if (process.env.TOKEN !== req.headers.token) {
        return res.status(401).json({ message: 'Token is not valid' });
    }
    next();
};
const generic = (req, res, next) => {
    var _a, _b;
    if (!((_a = req.body) === null || _a === void 0 ? void 0 : _a.placa) || !((_b = req.body) === null || _b === void 0 ? void 0 : _b.renavam)) {
        return res.status(400).json({ message: 'Placa and Renavam are required' });
    }
    return authenticate(req, res, next);
};
const validateMG = (req, res, next) => {
    var _a, _b;
    const fonte = (_a = req.body) === null || _a === void 0 ? void 0 : _a.fonte;
    if (fonte === 'diario' || (((_b = req.body) === null || _b === void 0 ? void 0 : _b.placa) && (fonte === undefined || fonte === 'todas'))) {
        return authenticate(req, res, next);
    }
    return generic(req, res, next);
};
exports.validateMG = validateMG;
exports.default = generic;
