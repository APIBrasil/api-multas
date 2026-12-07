"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.consultarMultasMG = void 0;
const consultaMultasPublicas_1 = require("../utils/consultaMultasPublicas");
async function consultarMultasMG(req, res, consultarDetran, descreverDetran) {
    const preparada = (0, consultaMultasPublicas_1.prepararConsultaMultasPublicas)(req.body);
    if ('mensagem' in preparada)
        return res.status(400).json({ code: 'MG_INVALID_INPUT', message: preparada.mensagem });
    try {
        const { data, fiscal, falhas, temDados } = await (0, consultaMultasPublicas_1.consultarMultasPublicas)(preparada.consulta, consultarDetran, descreverDetran);
        res.append('Access-Control-Expose-Headers', 'X-MG-SEF-Status, X-MG-SEF-Exercicios, X-MG-SEF-Consultado-Em, X-MG-DPVAT-Status, X-MG-Consulta-Status, X-MG-Fontes-Indisponiveis');
        res.set('X-MG-Consulta-Status', temDados ? 'parcial' : 'inconclusiva');
        if (falhas.size)
            res.set('X-MG-Fontes-Indisponiveis', [...falhas].sort().join(', '));
        res.set('X-MG-DPVAT-Status', 'historico_indisponivel');
        res.set('X-MG-SEF-Status', fiscal.status);
        if (fiscal.resultado) {
            res.set('X-MG-SEF-Exercicios', fiscal.resultado.exercicios.join(','));
            if (fiscal.resultado.consultadoEm)
                res.set('X-MG-SEF-Consultado-Em', fiscal.resultado.consultadoEm);
        }
        return res.status(temDados ? 200 : 502).json({ homolog: false, data });
    }
    catch (erro) {
        if (erro instanceof consultaMultasPublicas_1.ErroRelatorioPdf)
            return res.status(500).json({ code: erro.code, message: erro.message });
        throw erro;
    }
}
exports.consultarMultasMG = consultarMultasMG;
