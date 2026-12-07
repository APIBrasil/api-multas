"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.consulta = void 0;
const consultaMultasPublicas_1 = require("../utils/consultaMultasPublicas");
const diagnosticoConsultaPublica_1 = require("../utils/diagnosticoConsultaPublica");
const cacheConsultas_1 = require("../utils/cacheConsultas");
const chaveConsultaPublica_1 = require("../utils/chaveConsultaPublica");
const armazenamentoRelatoriosPdf_1 = require("../utils/armazenamentoRelatoriosPdf");
const cache = (0, cacheConsultas_1.criarCacheConsultas)({
    validar: async ({ corpo }) => {
        var _a, _b;
        const pdf = (_a = corpo === null || corpo === void 0 ? void 0 : corpo.data) === null || _a === void 0 ? void 0 : _a.pdf;
        const id = typeof pdf === 'string' ? (_b = /\/relatorios\/([a-f0-9]{48})\.pdf$/.exec(pdf)) === null || _b === void 0 ? void 0 : _b[1] : undefined;
        return id !== undefined && await (0, armazenamentoRelatoriosPdf_1.relatorioPdfDisponivel)(id);
    },
});
class Consulta {
    constructor() {
        this.index = async (req, res) => {
            const preparada = (0, consultaMultasPublicas_1.prepararConsultaMultasPublicas)(req.body, true);
            if ('mensagem' in preparada)
                return res.status(400).json({ code: 'CONSULTA_INVALID_INPUT', message: preparada.mensagem });
            res.set('Cache-Control', 'private, no-store');
            try {
                const replay = await cache.consultar((0, chaveConsultaPublica_1.chaveConsultaPublica)(req.body, preparada.consulta), async () => {
                    const { data, falhas, temDados, fontesConsultadas, resultadosPorFonte } = await (0, consultaMultasPublicas_1.consultarMultasPublicas)(preparada.consulta);
                    return { status: temDados ? 200 : 502, corpo: {
                            homolog: false,
                            data,
                            consulta: {
                                status: temDados ? 'parcial' : 'inconclusiva',
                                ...(0, diagnosticoConsultaPublica_1.descreverResultadoConsulta)(data.debitosMultas.quantidade, temDados),
                                coberturaNacionalCompleta: false,
                                fontesConsultadas,
                                resultadosPorFonte,
                                fontesIndisponiveis: [...falhas].sort(),
                            },
                        } };
                });
                res.append('Access-Control-Expose-Headers', 'X-Consulta-Cache, X-Consulta-Cache-Criado-Em, X-Consulta-Cache-Expira-Em');
                res.set('X-Consulta-Cache', replay.origem);
                if (replay.criadoEm !== null && replay.expiraEm !== null) {
                    res.set('X-Consulta-Cache-Criado-Em', new Date(replay.criadoEm).toISOString());
                    res.set('X-Consulta-Cache-Expira-Em', new Date(replay.expiraEm).toISOString());
                }
                return res.status(replay.resposta.status).json(replay.resposta.corpo);
            }
            catch (erro) {
                if (erro instanceof consultaMultasPublicas_1.ErroRelatorioPdf)
                    return res.status(500).json({ code: erro.code, message: erro.message });
                throw erro;
            }
        };
    }
}
exports.consulta = new Consulta();
