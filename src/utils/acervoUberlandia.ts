import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fonteSettranUberlandia } from './diarioUberlandia';
import type { OcorrenciaMulta } from './respostaDebitosMG';

type Periodo = { arquivo: string; dataInicial: string; dataFinal: string };
type AutoPublicado = { identificador: string; dataHoraMulta: string; descricao: string | null; local: string | null; valor: number | null };
const sincronizacoes = new Map<string, Promise<void>>();

function executar(acao: 'sincronizar' | 'consultar', entrada: Periodo & { placa?: string }): Promise<string> {
    const python = process.env.MG_ACERVO_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const script = join(__dirname, '..', '..', 'scripts', 'acervo_uberlandia.py');
    return new Promise((resolve, reject) => {
        const processo = execFile(python, ['-B', '-X', 'utf8', script, acao], {
            timeout: acao === 'sincronizar' ? 600000 : 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
        }, (erro, stdout) => erro ? reject(erro) : resolve(stdout));
        processo.stdin?.on('error', reject);
        processo.stdin?.end(JSON.stringify(entrada));
    });
}

function sincronizar(periodo: Periodo) {
    const chave = JSON.stringify([periodo.arquivo, periodo.dataInicial, periodo.dataFinal]);
    const emCurso = sincronizacoes.get(chave);
    if (emCurso) return emCurso;
    const atualizacao = executar('sincronizar', periodo)
        .then(() => {})
        .catch(() => {
            // Se a atualização falhar, a última importação completa de cada ano continua disponível.
            console.warn('Consulta de multas MG: UBERLANDIA_ACERVO_SYNC_FAILED');
        })
        .finally(() => sincronizacoes.delete(chave));
    sincronizacoes.set(chave, atualizacao);
    return atualizacao;
}

export function descreverErroAcervoUberlandia() {
    return { code: 'UBERLANDIA_ACERVO_UNAVAILABLE', status: 502, message: 'Não foi possível consultar o acervo histórico de Uberlândia.' };
}

export const acervoUberlandia = {
    async consultar(placa: string, dataInicial: string, dataFinal: string): Promise<OcorrenciaMulta[]> {
        const cache = process.env.XDG_CACHE_HOME || process.env.LOCALAPPDATA || join(homedir(), '.cache');
        const arquivo = process.env.MG_UBERLANDIA_ACERVO_DB || join(cache, 'api-multas', 'uberlandia.sqlite3');
        const periodo = { arquivo, dataInicial, dataFinal };
        await sincronizar(periodo);
        const autos: AutoPublicado[] = JSON.parse(await executar('consultar', { ...periodo, placa }));
        return autos.map(auto => ({
            identificador: auto.identificador, fonte: fonteSettranUberlandia, uf: 'MG',
            dataHoraMulta: auto.dataHoraMulta, valor: auto.valor, descricao: auto.descricao,
            dataVencimento: null, linhaDigitavel: null, local: auto.local,
        }));
    },
};
