"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.chaveConsultaPublica = void 0;
const node_path_1 = __importDefault(require("node:path"));
/** Distingue consultas validadas sem invalidar o período automático a cada virada de dia. */
function chaveConsultaPublica(entrada, consulta) {
    var _a;
    const periodo = entrada.dataInicial === undefined && entrada.dataFinal === undefined
        ? ['padrao', entrada.anoFabricacao === undefined ? null : Number(entrada.anoFabricacao)]
        : ['explicito', consulta.dataInicial, consulta.dataFinal];
    return JSON.stringify([
        'consulta-publica-v3', consulta.placa,
        (_a = consulta.renavam) !== null && _a !== void 0 ? _a : null,
        consulta.incluirPagas, periodo,
        process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
        node_path_1.default.resolve(process.env.PDF_STORAGE_DIR || '.cache/relatorios-pdf'),
    ]);
}
exports.chaveConsultaPublica = chaveConsultaPublica;
