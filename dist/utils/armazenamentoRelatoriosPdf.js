"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.lerRelatorioPdf = exports.relatorioPdfDisponivel = exports.publicarRelatorioPdf = void 0;
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:fs/promises");
const node_path_1 = __importDefault(require("node:path"));
const validadeMs = 24 * 60 * 60 * 1000;
const formatoId = /^[a-f0-9]{48}$/;
const formatoArquivo = /^[a-f0-9]{48}\.pdf$/;
function pastaRelatorios() {
    return node_path_1.default.resolve(process.env.PDF_STORAGE_DIR || '.cache/relatorios-pdf');
}
function basePublica() {
    const mensagem = 'PUBLIC_BASE_URL deve ser uma URL HTTP(S), sem credenciais, query ou fragmento.';
    let base;
    try {
        base = new URL(process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`);
    }
    catch (_a) {
        throw new Error(mensagem);
    }
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || /[?#]/.test(base.href)) {
        throw new Error(mensagem);
    }
    return base;
}
function naoEncontrado(erro) {
    return erro instanceof Error && 'code' in erro && erro.code === 'ENOENT';
}
async function limparExpirados(pasta) {
    const arquivos = await (0, promises_1.readdir)(pasta, { withFileTypes: true });
    for (const arquivo of arquivos) {
        if (!arquivo.isFile() || !formatoArquivo.test(arquivo.name))
            continue;
        const caminho = node_path_1.default.join(pasta, arquivo.name);
        try {
            const estado = await (0, promises_1.lstat)(caminho);
            if (estado.isFile() && Date.now() - estado.mtimeMs >= validadeMs)
                await (0, promises_1.unlink)(caminho);
        }
        catch (erro) {
            // Publicações simultâneas podem encontrar o mesmo expirado antes de outra removê-lo.
            if (!naoEncontrado(erro))
                throw erro;
        }
    }
}
async function publicarRelatorioPdf(arquivo) {
    const base = basePublica();
    const pasta = pastaRelatorios();
    await (0, promises_1.mkdir)(pasta, { recursive: true });
    await limparExpirados(pasta);
    const id = (0, node_crypto_1.randomBytes)(24).toString('hex');
    await (0, promises_1.writeFile)(node_path_1.default.join(pasta, id + '.pdf'), arquivo, { flag: 'wx', mode: 0o600 });
    base.pathname = base.pathname.replace(/\/+$/, '') + '/relatorios/' + id + '.pdf';
    return base.href;
}
exports.publicarRelatorioPdf = publicarRelatorioPdf;
async function relatorioPdfDisponivel(id) {
    if (!formatoId.test(id))
        return false;
    try {
        const estado = await (0, promises_1.lstat)(node_path_1.default.join(pastaRelatorios(), id + '.pdf'));
        return estado.isFile() && Date.now() - estado.mtimeMs < validadeMs;
    }
    catch (erro) {
        if (naoEncontrado(erro))
            return false;
        throw erro;
    }
}
exports.relatorioPdfDisponivel = relatorioPdfDisponivel;
async function lerRelatorioPdf(id) {
    if (!formatoId.test(id))
        return null;
    const caminho = node_path_1.default.join(pastaRelatorios(), id + '.pdf');
    try {
        const estado = await (0, promises_1.lstat)(caminho);
        if (!estado.isFile() || Date.now() - estado.mtimeMs >= validadeMs)
            return null;
        return await (0, promises_1.readFile)(caminho);
    }
    catch (erro) {
        // A limpeza de outra consulta pode remover o arquivo entre a inspeção e a leitura.
        if (naoEncontrado(erro))
            return null;
        throw erro;
    }
}
exports.lerRelatorioPdf = lerRelatorioPdf;
