import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const validadeMs = 24 * 60 * 60 * 1000;
const formatoId = /^[a-f0-9]{48}$/;
const formatoArquivo = /^[a-f0-9]{48}\.pdf$/;

function pastaRelatorios() {
    return path.resolve(process.env.PDF_STORAGE_DIR || '.cache/relatorios-pdf');
}

function basePublica() {
    const mensagem = 'PUBLIC_BASE_URL deve ser uma URL HTTP(S), sem credenciais, query ou fragmento.';
    let base: URL;
    try {
        base = new URL(process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`);
    } catch {
        throw new Error(mensagem);
    }
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || /[?#]/.test(base.href)) {
        throw new Error(mensagem);
    }
    return base;
}

function naoEncontrado(erro: unknown) {
    return erro instanceof Error && 'code' in erro && erro.code === 'ENOENT';
}

async function limparExpirados(pasta: string) {
    const arquivos = await readdir(pasta, { withFileTypes: true });
    for (const arquivo of arquivos) {
        if (!arquivo.isFile() || !formatoArquivo.test(arquivo.name)) continue;
        const caminho = path.join(pasta, arquivo.name);
        try {
            const estado = await lstat(caminho);
            if (estado.isFile() && Date.now() - estado.mtimeMs >= validadeMs) await unlink(caminho);
        } catch (erro) {
            // Publicações simultâneas podem encontrar o mesmo expirado antes de outra removê-lo.
            if (!naoEncontrado(erro)) throw erro;
        }
    }
}

export async function publicarRelatorioPdf(arquivo: Buffer): Promise<string> {
    const base = basePublica();
    const pasta = pastaRelatorios();
    await mkdir(pasta, { recursive: true });
    await limparExpirados(pasta);
    const id = randomBytes(24).toString('hex');
    await writeFile(path.join(pasta, id + '.pdf'), arquivo, { flag: 'wx', mode: 0o600 });
    base.pathname = base.pathname.replace(/\/+$/, '') + '/relatorios/' + id + '.pdf';
    return base.href;
}

export async function relatorioPdfDisponivel(id: string): Promise<boolean> {
    if (!formatoId.test(id)) return false;
    try {
        const estado = await lstat(path.join(pastaRelatorios(), id + '.pdf'));
        return estado.isFile() && Date.now() - estado.mtimeMs < validadeMs;
    } catch (erro) {
        if (naoEncontrado(erro)) return false;
        throw erro;
    }
}

export async function lerRelatorioPdf(id: string): Promise<Buffer | null> {
    if (!formatoId.test(id)) return null;
    const caminho = path.join(pastaRelatorios(), id + '.pdf');
    try {
        const estado = await lstat(caminho);
        if (!estado.isFile() || Date.now() - estado.mtimeMs >= validadeMs) return null;
        return await readFile(caminho);
    } catch (erro) {
        // A limpeza de outra consulta pode remover o arquivo entre a inspeção e a leitura.
        if (naoEncontrado(erro)) return null;
        throw erro;
    }
}
