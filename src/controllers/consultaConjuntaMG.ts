import { Request, Response } from 'express';
import type { mg } from './MGController';
import { consultarMultasPublicas, prepararConsultaMultasPublicas, DescreverErro, ErroRelatorioPdf } from '../utils/consultaMultasPublicas';

export async function consultarMultasMG(req: Request, res: Response, consultarDetran: typeof mg.scrap, descreverDetran: DescreverErro) {
    const preparada = prepararConsultaMultasPublicas(req.body);
    if ('mensagem' in preparada) return res.status(400).json({ code: 'MG_INVALID_INPUT', message: preparada.mensagem });
    try {
        const { data, fiscal, falhas, temDados } = await consultarMultasPublicas(preparada.consulta, consultarDetran, descreverDetran);
        res.append('Access-Control-Expose-Headers', 'X-MG-SEF-Status, X-MG-SEF-Exercicios, X-MG-SEF-Consultado-Em, X-MG-DPVAT-Status, X-MG-Consulta-Status, X-MG-Fontes-Indisponiveis');
        res.set('X-MG-Consulta-Status', temDados ? 'parcial' : 'inconclusiva');
        if (falhas.size) res.set('X-MG-Fontes-Indisponiveis', [...falhas].sort().join(', '));
        res.set('X-MG-DPVAT-Status', 'historico_indisponivel');
        res.set('X-MG-SEF-Status', fiscal.status);
        if (fiscal.resultado) {
            res.set('X-MG-SEF-Exercicios', fiscal.resultado.exercicios.join(','));
            if (fiscal.resultado.consultadoEm) res.set('X-MG-SEF-Consultado-Em', fiscal.resultado.consultadoEm);
        }
        return res.status(temDados ? 200 : 502).json({ homolog: false, data });
    } catch (erro) {
        if (erro instanceof ErroRelatorioPdf) return res.status(500).json({ code: erro.code, message: erro.message });
        throw erro;
    }
}
