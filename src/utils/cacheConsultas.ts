import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const validadeMs = 24 * 60 * 60 * 1000;
const formatoArquivo = /^[a-f0-9]{64}\.json$/;

export type RespostaCache = { status: number; corpo: unknown };
export type ReplayConsulta = {
    resposta: RespostaCache;
    origem: 'MISS' | 'HIT' | 'COALESCED' | 'BYPASS';
    criadoEm: number | null;
    expiraEm: number | null;
};
type RegistroCache = { versao: 1; criadoEm: number; expiraEm: number; resposta: RespostaCache };
type OpcoesCache = {
    diretorio?: () => string;
    agora?: () => number;
    validar?: (resposta: RespostaCache) => Promise<boolean>;
};

function naoEncontrado(erro: unknown) {
    return erro instanceof Error && 'code' in erro && erro.code === 'ENOENT';
}

function registroValido(valor: unknown): valor is RegistroCache {
    if (!valor || typeof valor !== 'object') return false;
    const registro = valor as Partial<RegistroCache>;
    return registro.versao === 1 && Number.isSafeInteger(registro.criadoEm) && registro.criadoEm! >= 0
        && Number.isSafeInteger(registro.expiraEm) && registro.expiraEm === registro.criadoEm! + validadeMs
        && registro.resposta?.status === 200 && Object.prototype.hasOwnProperty.call(registro.resposta, 'corpo');
}

async function lerRegistro(caminho: string): Promise<RegistroCache | null> {
    try {
        const estado = await lstat(caminho);
        if (!estado.isFile()) return null;
        const registro: unknown = JSON.parse(await readFile(caminho, 'utf8'));
        return registroValido(registro) ? registro : null;
    } catch (erro) {
        // Ausência e gravação interrompida são cache miss; outros erros não devem impedir a coleta.
        if (!naoEncontrado(erro) && !(erro instanceof SyntaxError)) console.warn('Cache de consultas: leitura indisponível.');
        return null;
    }
}

async function limparExpirados(pasta: string, agora: number) {
    const arquivos = await readdir(pasta, { withFileTypes: true });
    for (const arquivo of arquivos) {
        if (!arquivo.isFile() || !formatoArquivo.test(arquivo.name)) continue;
        const caminho = path.join(pasta, arquivo.name);
        const registro = await lerRegistro(caminho);
        if (!registro || agora < registro.expiraEm) continue;
        try {
            await unlink(caminho);
        } catch (erro) {
            // Outra publicação pode limpar o mesmo registro expirado.
            if (!naoEncontrado(erro)) throw erro;
        }
    }
}

async function gravarRegistro(pasta: string, nome: string, registro: RegistroCache, agora: number) {
    const temporario = path.join(pasta, `${nome}.${randomBytes(12).toString('hex')}.tmp`);
    try {
        await mkdir(pasta, { recursive: true });
        await limparExpirados(pasta, agora);
        await writeFile(temporario, JSON.stringify(registro), { flag: 'wx', mode: 0o600 });
        await rename(temporario, path.join(pasta, nome));
        return true;
    } catch {
        console.warn('Cache de consultas: gravação indisponível; resposta entregue sem cache.');
        return false;
    } finally {
        try {
            await unlink(temporario);
        } catch (erro) {
            if (!naoEncontrado(erro)) console.warn('Cache de consultas: limpeza do arquivo temporário indisponível.');
        }
    }
}

export function criarCacheConsultas(opcoes: OpcoesCache = {}) {
    const diretorio = opcoes.diretorio ?? (() => process.env.CONSULTA_CACHE_DIR || '.cache/consultas');
    const agora = opcoes.agora ?? Date.now;
    const emAndamento = new Map<string, Promise<ReplayConsulta>>();
    const publicacoes = new Map<string, Promise<boolean>>();

    async function publicar(pasta: string, nome: string, registro: RegistroCache) {
        const gravar = () => gravarRegistro(pasta, nome, registro, agora());
        const anterior = publicacoes.get(pasta);
        // A limpeza não pode remover uma renovação publicada depois da leitura do registro vencido.
        const publicacao = anterior ? anterior.then(gravar, gravar) : gravar();
        publicacoes.set(pasta, publicacao);
        try {
            return await publicacao;
        } finally {
            if (publicacoes.get(pasta) === publicacao) publicacoes.delete(pasta);
        }
    }

    async function obter(pasta: string, nome: string, buscar: () => Promise<RespostaCache>): Promise<ReplayConsulta> {
        const anterior = await lerRegistro(path.join(pasta, nome));
        const instante = agora();
        if (anterior && instante >= anterior.criadoEm && instante < anterior.expiraEm) {
            let valido = true;
            try {
                if (opcoes.validar) valido = await opcoes.validar(structuredClone(anterior.resposta));
            } catch {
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
        const registro: RegistroCache = { versao: 1, criadoEm, expiraEm, resposta: structuredClone(resposta) };
        const gravado = await publicar(pasta, nome, registro);
        return gravado
            ? { resposta: registro.resposta, origem: 'MISS', criadoEm, expiraEm }
            : { resposta, origem: 'BYPASS', criadoEm: null, expiraEm: null };
    }

    return {
        async consultar(chave: string, buscar: () => Promise<RespostaCache>): Promise<ReplayConsulta> {
            const pasta = path.resolve(diretorio());
            const nome = createHash('sha256').update(chave).digest('hex') + '.json';
            const identificador = path.join(pasta, nome);
            const pendente = emAndamento.get(identificador);
            if (pendente) {
                const resultado = structuredClone(await pendente);
                if (resultado.origem !== 'BYPASS') resultado.origem = 'COALESCED';
                return resultado;
            }
            const consulta = obter(pasta, nome, buscar);
            emAndamento.set(identificador, consulta);
            try {
                return structuredClone(await consulta);
            } finally {
                emAndamento.delete(identificador);
            }
        },
    };
}
