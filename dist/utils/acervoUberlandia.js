"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.acervoUberlandia = exports.descreverErroAcervoUberlandia = void 0;
const node_child_process_1 = require("node:child_process");
const node_os_1 = require("node:os");
const node_path_1 = require("node:path");
const diarioUberlandia_1 = require("./diarioUberlandia");
const sincronizacoes = new Map();
function executar(acao, entrada) {
    const python = process.env.MG_ACERVO_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const script = (0, node_path_1.join)(__dirname, '..', '..', 'scripts', 'acervo_uberlandia.py');
    return new Promise((resolve, reject) => {
        var _a, _b;
        const processo = (0, node_child_process_1.execFile)(python, ['-B', '-X', 'utf8', script, acao], {
            timeout: acao === 'sincronizar' ? 600000 : 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
        }, (erro, stdout) => erro ? reject(erro) : resolve(stdout));
        (_a = processo.stdin) === null || _a === void 0 ? void 0 : _a.on('error', reject);
        (_b = processo.stdin) === null || _b === void 0 ? void 0 : _b.end(JSON.stringify(entrada));
    });
}
function sincronizar(periodo) {
    const chave = JSON.stringify([periodo.arquivo, periodo.dataInicial, periodo.dataFinal]);
    const emCurso = sincronizacoes.get(chave);
    if (emCurso)
        return emCurso;
    const atualizacao = executar('sincronizar', periodo)
        .then(() => { })
        .catch(() => {
        // Se a atualização falhar, a última importação completa de cada ano continua disponível.
        console.warn('Consulta de multas MG: UBERLANDIA_ACERVO_SYNC_FAILED');
    })
        .finally(() => sincronizacoes.delete(chave));
    sincronizacoes.set(chave, atualizacao);
    return atualizacao;
}
function descreverErroAcervoUberlandia() {
    return { code: 'UBERLANDIA_ACERVO_UNAVAILABLE', status: 502, message: 'Não foi possível consultar o acervo histórico de Uberlândia.' };
}
exports.descreverErroAcervoUberlandia = descreverErroAcervoUberlandia;
exports.acervoUberlandia = {
    async consultar(placa, dataInicial, dataFinal) {
        const cache = process.env.XDG_CACHE_HOME || process.env.LOCALAPPDATA || (0, node_path_1.join)((0, node_os_1.homedir)(), '.cache');
        const arquivo = process.env.MG_UBERLANDIA_ACERVO_DB || (0, node_path_1.join)(cache, 'api-multas', 'uberlandia.sqlite3');
        const periodo = { arquivo, dataInicial, dataFinal };
        await sincronizar(periodo);
        const autos = JSON.parse(await executar('consultar', { ...periodo, placa }));
        return autos.map(auto => ({
            identificador: auto.identificador, fonte: diarioUberlandia_1.fonteSettranUberlandia, uf: 'MG',
            dataHoraMulta: auto.dataHoraMulta, valor: auto.valor, descricao: auto.descricao,
            dataVencimento: null, linhaDigitavel: null, local: auto.local,
        }));
    },
};
