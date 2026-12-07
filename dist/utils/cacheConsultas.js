"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.criarCacheConsultas = void 0;
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const validadeMs = 24 * 60 * 60 * 1000;
const formatoArquivo = /^[a-f0-9]{64}\.json$/;
function naoEncontrado(erro) {
    return erro instanceof Error && 'code' in erro && erro.code === 'ENOENT';
}
function registroValido(valor) {
    var _a;
    if (!valor || typeof valor !== 'object')
        return false;
    const registro = valor;
    return registro.versao === 1 && Number.isSafeInteger(registro.criadoEm) && registro.criadoEm >= 0
        && Number.isSafeInteger(registro.expiraEm) && registro.expiraEm === registro.criadoEm + validadeMs
        && ((_a = registro.resposta) === null || _a === void 0 ? void 0 : _a.status) === 200 && Object.prototype.hasOwnProperty.call(registro.resposta, 'corpo');
}
async function lerRegistro(caminho) {
    try {
        const estado = await (0, promises_1.lstat)(caminho);
        if (!estado.isFile())
            return null;
        const registro = JSON.parse(await (0, promises_1.readFile)(caminho, 'utf8'));
        return registroValido(registro) ? registro : null;
    }
    catch (erro) {
        // Ausência e gravação interrompida são cache miss; outros erros não devem impedir a coleta.
        if (!naoEncontrado(erro) && !(erro instanceof SyntaxError))
            console.warn('Cache de consultas: leitura indisponível.');
        return null;
    }
}
async function limparExpirados(pasta, agora) {
    const arquivos = await (0, promises_1.readdir)(pasta, { withFileTypes: true });
    for (const arquivo of arquivos) {
        if (!arquivo.isFile() || !formatoArquivo.test(arquivo.name))
            continue;
        const caminho = node_path_1.default.join(pasta, arquivo.name);
        const registro = await lerRegistro(caminho);
        if (!registro || agora < registro.expiraEm)
            continue;
        try {
            await (0, promises_1.unlink)(caminho);
        }
        catch (erro) {
            // Outra publicação pode limpar o mesmo registro expirado.
            if (!naoEncontrado(erro))
                throw erro;
        }
    }
}
async function gravarRegistro(pasta, nome, registro, agora) {
    const temporario = node_path_1.default.join(pasta, `${nome}.${(0, node_crypto_1.randomBytes)(12).toString('hex')}.tmp`);
    try {
        await (0, promises_1.mkdir)(pasta, { recursive: true });
        await limparExpirados(pasta, agora);
        await (0, promises_1.writeFile)(temporario, JSON.stringify(registro), { flag: 'wx', mode: 0o600 });
        await (0, promises_1.rename)(temporario, node_path_1.default.join(pasta, nome));
        return true;
    }
    catch (_a) {
        console.warn('Cache de consultas: gravação indisponível; resposta entregue sem cache.');
        return false;
    }
    finally {
        try {
            await (0, promises_1.unlink)(temporario);
        }
        catch (erro) {
            if (!naoEncontrado(erro))
                console.warn('Cache de consultas: limpeza do arquivo temporário indisponível.');
        }
    }
}
function criarCacheConsultas(opcoes = {}) {
    var _a, _b;
    const diretorio = (_a = opcoes.diretorio) !== null && _a !== void 0 ? _a : (() => process.env.CONSULTA_CACHE_DIR || '.cache/consultas');
    const agora = (_b = opcoes.agora) !== null && _b !== void 0 ? _b : Date.now;
    const emAndamento = new Map();
    const publicacoes = new Map();
    async function publicar(pasta, nome, registro) {
        const gravar = () => gravarRegistro(pasta, nome, registro, agora());
        const anterior = publicacoes.get(pasta);
        // A limpeza não pode remover uma renovação publicada depois da leitura do registro vencido.
        const publicacao = anterior ? anterior.then(gravar, gravar) : gravar();
        publicacoes.set(pasta, publicacao);
        try {
            return await publicacao;
        }
        finally {
            if (publicacoes.get(pasta) === publicacao)
                publicacoes.delete(pasta);
        }
    }
    async function obter(pasta, nome, buscar) {
        const anterior = await lerRegistro(node_path_1.default.join(pasta, nome));
        const instante = agora();
        if (anterior && instante >= anterior.criadoEm && instante < anterior.expiraEm) {
            let valido = true;
            try {
                if (opcoes.validar)
                    valido = await opcoes.validar(structuredClone(anterior.resposta));
            }
            catch (_a) {
                valido = false;
                console.warn('Cache de consultas: replay indisponível; consultando novamente.');
            }
            if (valido && agora() < anterior.expiraEm) {
                return { resposta: anterior.resposta, origem: 'HIT', criadoEm: anterior.criadoEm, expiraEm: anterior.expiraEm };
            }
        }
        // O PDF nasce no fim da coleta; iniciar o TTL antes dela evita um replay mais duradouro que o arquivo.
        const criadoEm = agora();
        const resposta = await buscar();
        const expiraEm = criadoEm + validadeMs;
        if (resposta.status !== 200 || agora() < criadoEm || agora() >= expiraEm) {
            return { resposta, origem: 'BYPASS', criadoEm: null, expiraEm: null };
        }
        const registro = { versao: 1, criadoEm, expiraEm, resposta: structuredClone(resposta) };
        const gravado = await publicar(pasta, nome, registro);
        return gravado
            ? { resposta: registro.resposta, origem: 'MISS', criadoEm, expiraEm }
            : { resposta, origem: 'BYPASS', criadoEm: null, expiraEm: null };
    }
    return {
        async consultar(chave, buscar) {
            const pasta = node_path_1.default.resolve(diretorio());
            const nome = (0, node_crypto_1.createHash)('sha256').update(chave).digest('hex') + '.json';
            const identificador = node_path_1.default.join(pasta, nome);
            const pendente = emAndamento.get(identificador);
            if (pendente) {
                const resultado = structuredClone(await pendente);
                if (resultado.origem !== 'BYPASS')
                    resultado.origem = 'COALESCED';
                return resultado;
            }
            const consulta = obter(pasta, nome, buscar);
            emAndamento.set(identificador, consulta);
            try {
                return structuredClone(await consulta);
            }
            finally {
                emAndamento.delete(identificador);
            }
        },
    };
}
exports.criarCacheConsultas = criarCacheConsultas;
