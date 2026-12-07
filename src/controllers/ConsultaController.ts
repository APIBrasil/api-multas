import { Request, Response } from 'express';
import { consultarMultasPublicas, consultarMultasNacionais, prepararConsultaMultasPublicas, ErroRelatorioPdf } from '../utils/consultaMultasPublicas';
import { descreverResultadoConsulta } from '../utils/diagnosticoConsultaPublica';
import { criarCacheConsultas } from '../utils/cacheConsultas';
import { chaveConsultaPublica, PerfilConsultaPublica } from '../utils/chaveConsultaPublica';
import { relatorioPdfDisponivel } from '../utils/armazenamentoRelatoriosPdf';

const cache = criarCacheConsultas({
    validar: async ({ corpo }) => {
        const pdf = (corpo as { data?: { pdf?: unknown } } | null)?.data?.pdf;
        const id = typeof pdf === 'string' ? /\/relatorios\/([a-f0-9]{48})\.pdf$/.exec(pdf)?.[1] : undefined;
        return id !== undefined && await relatorioPdfDisponivel(id);
    },
});

class Consulta {
    index = (req: Request, res: Response) => this.executar(req, res, 'publica');
    nacional = (req: Request, res: Response) => this.executar(req, res, 'nacional');

    private async executar(req: Request, res: Response, perfil: PerfilConsultaPublica) {
        const preparada = prepararConsultaMultasPublicas(req.body, true);
        if ('mensagem' in preparada) return res.status(400).json({ code: 'CONSULTA_INVALID_INPUT', message: preparada.mensagem });
        res.set('Cache-Control', 'private, no-store');
        try {
            const replay = await cache.consultar(chaveConsultaPublica(req.body, preparada.consulta, perfil), async () => {
                const buscar = perfil === 'nacional' ? consultarMultasNacionais : consultarMultasPublicas;
                const { data, falhas, temDados, fontesConsultadas, resultadosPorFonte } = await buscar(preparada.consulta);
                return { status: temDados ? 200 : 502, corpo: {
                    homolog: false,
                    data,
                    consulta: {
                        status: temDados ? 'parcial' : 'inconclusiva',
                        ...descreverResultadoConsulta(data.debitosMultas.quantidade, temDados),
                        coberturaNacionalCompleta: false,
                        ...(perfil === 'nacional' ? { perfil, fontesNaoConsultadas: [{ fonte: 'DETRAN-MG', motivo: 'GOV_BR_REQUIRED' }] } : {}),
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
        } catch (erro) {
            if (erro instanceof ErroRelatorioPdf) return res.status(500).json({ code: erro.code, message: erro.message });
            throw erro;
        }
    }
}

export const consulta = new Consulta();
