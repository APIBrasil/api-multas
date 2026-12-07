const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { test } = require('node:test');
const { setTimeout: aguardar } = require('node:timers/promises');

const modulo = path.resolve(__dirname, '../dist/utils/cacheConsultas.js');
const executar = promisify(execFile);
const dia = 24 * 60 * 60 * 1000;
const instante = Date.parse('2026-12-05T12:00:00Z');
const chave = JSON.stringify(['TST1C34', '00000000000']);
const resposta = { status: 200, corpo: { homolog: false, data: { pdf: 'https://api.test/relatorios/abc.pdf', multas: [1] }, consulta: { status: 'parcial' } } };

async function preparar(t) {
    const pasta = await fs.mkdtemp(path.join(tmpdir(), 'api-multas-cache-'));
    t.after(async () => {
        assert.equal(path.dirname(path.resolve(pasta)), path.resolve(tmpdir()));
        assert.ok(path.basename(pasta).startsWith('api-multas-cache-'));
        await fs.rm(pasta, { recursive: true, force: true });
    });
    let agora = instante;
    const { criarCacheConsultas } = require(modulo);
    const opcoes = { diretorio: () => pasta, agora: () => agora };
    return { pasta, opcoes, cache: criarCacheConsultas(opcoes), avancar: ms => { agora += ms; }, definirAgora: valor => { agora = valor; } };
}

function arquivo(pasta, identificador = chave) {
    return path.join(pasta, createHash('sha256').update(identificador).digest('hex') + '.json');
}

/** Replay deve preservar o JSON original e expirar sem renovar o prazo a cada leitura. */
test('reproduz a resposta até um milissegundo antes das 24h e renova no limite exato', async t => {
    const cenario = await preparar(t);
    let consultas = 0;
    const buscar = async () => { consultas++; return structuredClone(resposta); };
    const primeira = await cenario.cache.consultar(chave, buscar);
    assert.equal(primeira.origem, 'MISS');
    assert.equal(primeira.criadoEm, instante);
    assert.equal(primeira.expiraEm, instante + dia);
    cenario.avancar(dia - 1);
    const replay = await cenario.cache.consultar(chave, buscar);
    assert.equal(replay.origem, 'HIT');
    assert.deepEqual(replay.resposta, resposta);
    assert.equal(replay.expiraEm, primeira.expiraEm);
    assert.equal(consultas, 1);
    cenario.avancar(1);
    const renovada = await cenario.cache.consultar(chave, buscar);
    assert.equal(renovada.origem, 'MISS');
    assert.equal(renovada.criadoEm, instante + dia);
    assert.equal(consultas, 2);
});

/** A validade não pode ultrapassar a do PDF publicado depois da coleta demorada. */
test('conta as 24h a partir do início da coleta e não do momento da gravação', async t => {
    const cenario = await preparar(t);
    const primeira = await cenario.cache.consultar(chave, async () => {
        cenario.avancar(10 * 60 * 1000);
        return resposta;
    });
    assert.equal(primeira.criadoEm, instante);
    assert.equal(primeira.expiraEm, instante + dia);
    cenario.definirAgora(instante + dia);
    let atualizou = false;
    await cenario.cache.consultar(chave, async () => { atualizou = true; return resposta; });
    assert.equal(atualizou, true);
});

/** Reinício do processo não pode obrigar nova consulta enquanto o registro em disco é válido. */
test('recupera o replay em outra instância e outro processo', async t => {
    const cenario = await preparar(t);
    await cenario.cache.consultar(chave, async () => resposta);
    const outra = require(modulo).criarCacheConsultas(cenario.opcoes);
    const replay = await outra.consultar(chave, async () => { throw new Error('não deve consultar'); });
    assert.equal(replay.origem, 'HIT');
    assert.deepEqual(replay.resposta, resposta);
    const programa = "const cache = require(process.argv[1]).criarCacheConsultas({diretorio:()=>process.argv[2],agora:()=>Number(process.argv[4])}); cache.consultar(process.argv[3], async()=>{throw new Error('coleta inesperada')}).then(r=>process.stdout.write(JSON.stringify(r))).catch(()=>{process.exitCode=1});";
    const { stdout } = await executar(process.execPath, ['-e', programa, modulo, cenario.pasta, chave, String(instante)]);
    assert.deepEqual(JSON.parse(stdout).resposta, resposta);
});

/** Chamadas concorrentes para uma consulta não podem abrir coletores duplicados nem compartilhar objetos mutáveis. */
test('reúne chamadas em andamento e devolve respostas independentes de mutações', async t => {
    const cenario = await preparar(t);
    let liberar;
    let iniciou;
    const iniciada = new Promise(resolve => { iniciou = resolve; });
    const aguardar = new Promise(resolve => { liberar = resolve; });
    let consultas = 0;
    const buscar = async () => { consultas++; iniciou(); await aguardar; return structuredClone(resposta); };
    const primeira = cenario.cache.consultar(chave, buscar);
    await iniciada;
    const outras = Array.from({ length: 10 }, () => cenario.cache.consultar(chave, buscar));
    liberar();
    const resultados = await Promise.all([primeira, ...outras]);
    assert.equal(consultas, 1);
    assert.equal(resultados[0].origem, 'MISS');
    assert.ok(resultados.slice(1).every(item => item.origem === 'COALESCED'));
    resultados[0].resposta.corpo.data.multas.push(99);
    assert.deepEqual(resultados[1].resposta, resposta);
    const replay = await cenario.cache.consultar(chave, buscar);
    assert.deepEqual(replay.resposta, resposta);
    assert.deepEqual((await fs.readdir(cenario.pasta)).filter(nome => nome.endsWith('.tmp')), []);
});

/** Falhas temporárias não podem bloquear a recuperação das fontes durante um dia inteiro. */
test('não guarda falhas HTTP ou exceções e libera a consulta após falhar', async t => {
    const cenario = await preparar(t);
    for (const status of [400, 401, 500, 502]) {
        const falha = await cenario.cache.consultar(chave, async () => ({ status, corpo: { message: 'indisponível' } }));
        assert.equal(falha.origem, 'BYPASS');
        assert.equal(falha.criadoEm, null);
        assert.equal(falha.expiraEm, null);
    }
    await assert.rejects(cenario.cache.consultar(chave, async () => { throw new Error('falhou'); }), /falhou/);
    assert.deepEqual(await fs.readdir(cenario.pasta), []);
    assert.equal((await cenario.cache.consultar(chave, async () => resposta)).origem, 'MISS');
});

/** Identificadores distintos ou mudanças de armazenamento não podem retornar o resultado de outra consulta. */
test('isola chaves, usa nomes opacos e lê o diretório em runtime', async t => {
    const cenario = await preparar(t);
    const subpasta = path.join(cenario.pasta, 'outro');
    let pastaAtual = cenario.pasta;
    const cache = require(modulo).criarCacheConsultas({ diretorio: () => pastaAtual, agora: () => instante });
    const outraChave = JSON.stringify(['TST1C34', '00000000001']);
    await cache.consultar(chave, async () => resposta);
    const segunda = await cache.consultar(outraChave, async () => ({ status: 200, corpo: { outro: true } }));
    assert.deepEqual(segunda.resposta.corpo, { outro: true });
    pastaAtual = subpasta;
    assert.equal((await cache.consultar(chave, async () => resposta)).origem, 'MISS');
    const nomes = await fs.readdir(cenario.pasta);
    assert.ok(nomes.filter(nome => nome !== 'outro').every(nome => /^[a-f0-9]{64}\.json$/.test(nome)));
    assert.ok(!nomes.join(' ').includes('TST1C34'));
});

/** Um arquivo corrompido, futuro ou incompatível não pode ser apresentado como replay válido. */
test('ignora registros corrompidos, timestamps futuros e validade adulterada', async t => {
    const cenario = await preparar(t);
    const nome = arquivo(cenario.pasta);
    await cenario.cache.consultar(chave, async () => resposta);
    const original = JSON.parse(await fs.readFile(nome, 'utf8'));
    const invalidos = [
        '{incompleto',
        JSON.stringify({ ...original, criadoEm: instante + 1, expiraEm: instante + dia + 1 }),
        JSON.stringify({ ...original, expiraEm: instante + dia * 2 }),
        JSON.stringify({ ...original, resposta: { status: 502, corpo: {} } }),
        JSON.stringify({ ...original, resposta: { status: 200 } }),
    ];
    for (const invalido of invalidos) {
        await fs.writeFile(nome, invalido);
        let consultou = false;
        const resultado = await cenario.cache.consultar(chave, async () => { consultou = true; return resposta; });
        assert.equal(consultou, true);
        assert.equal(resultado.origem, 'MISS');
        assert.deepEqual(resultado.resposta, resposta);
    }
});

/** Uma falha no disco não pode transformar uma resposta válida das fontes em erro da API. */
test('devolve a consulta fresca quando o caminho do cache não pode ser usado', async t => {
    const cenario = await preparar(t);
    const caminhoInvalido = path.join(cenario.pasta, 'arquivo-em-vez-de-pasta');
    await fs.writeFile(caminhoInvalido, 'preservar');
    const avisos = [];
    t.mock.method(console, 'warn', mensagem => avisos.push(mensagem));
    const cache = require(modulo).criarCacheConsultas({ diretorio: () => caminhoInvalido, agora: () => instante });
    const retorno = await cache.consultar(chave, async () => resposta);
    assert.equal(retorno.origem, 'BYPASS');
    assert.deepEqual(retorno.resposta, resposta);
    assert.ok(avisos.length > 0);
    assert.ok(avisos.every(aviso => !aviso.includes(cenario.pasta) && !aviso.includes('TST1C34')));
    assert.equal(await fs.readFile(caminhoInvalido, 'utf8'), 'preservar');
});

/** Um replay que aponta para um PDF removido precisa ser substituído por uma consulta utilizável. */
test('consulta novamente quando a validação do replay rejeita ou falha', async t => {
    const cenario = await preparar(t);
    await cenario.cache.consultar(chave, async () => resposta);
    for (const validar of [async () => false, async () => { throw new Error('PDF indisponível'); }]) {
        const cache = require(modulo).criarCacheConsultas({ ...cenario.opcoes, validar });
        let consultou = false;
        const retorno = await cache.consultar(chave, async () => { consultou = true; return resposta; });
        assert.equal(consultou, true);
        assert.equal(retorno.origem, 'MISS');
    }
});

/** A limpeza tem de atingir apenas registros próprios expirados, sem atravessar diretórios. */
test('limpa registros vencidos e preserva recentes, arquivos externos e subdiretórios', async t => {
    const cenario = await preparar(t);
    const expirado = arquivo(cenario.pasta, 'expirado');
    await cenario.cache.consultar('expirado', async () => resposta);
    cenario.avancar(dia);
    const preservados = ['leia-me.json', 'A'.repeat(64) + '.json', 'b'.repeat(64) + '.txt'];
    for (const nome of preservados) await fs.writeFile(path.join(cenario.pasta, nome), 'preservar');
    const subpasta = path.join(cenario.pasta, 'c'.repeat(64) + '.json');
    await fs.mkdir(subpasta);
    await fs.writeFile(path.join(subpasta, 'interno'), 'preservar');
    await cenario.cache.consultar('recente', async () => resposta);
    await assert.rejects(fs.stat(expirado), { code: 'ENOENT' });
    assert.ok((await fs.stat(arquivo(cenario.pasta, 'recente'))).isFile());
    for (const nome of preservados) assert.equal(await fs.readFile(path.join(cenario.pasta, nome), 'utf8'), 'preservar');
    assert.equal(await fs.readFile(path.join(subpasta, 'interno'), 'utf8'), 'preservar');
});

/** Uma limpeza que já leu o vencido não pode apagar a resposta recém-publicada de outra placa. */
test('preserva a renovação de uma consulta durante a limpeza de outra publicação', async t => {
    const cenario = await preparar(t);
    await cenario.cache.consultar('A', async () => resposta);
    cenario.avancar(dia);
    let liberarColeta;
    let informarColeta;
    const coletaIniciada = new Promise(resolve => { informarColeta = resolve; });
    const coletaLiberada = new Promise(resolve => { liberarColeta = resolve; });
    const renovacao = cenario.cache.consultar('A', async () => {
        informarColeta();
        await coletaLiberada;
        return { status: 200, corpo: { renovada: true } };
    });
    await coletaIniciada;
    const caminhoA = arquivo(cenario.pasta, 'A');
    let liberarLimpeza;
    let informarLimpeza;
    let informarPublicacao;
    const limpezaCapturada = new Promise(resolve => { informarLimpeza = resolve; });
    const limpezaLiberada = new Promise(resolve => { liberarLimpeza = resolve; });
    const renovacaoPublicada = new Promise(resolve => { informarPublicacao = resolve; });
    let capturou = false;
    const lerArquivo = fs.readFile;
    const renomear = fs.rename;
    t.mock.method(fs, 'readFile', async (...args) => {
        const conteudo = await lerArquivo(...args);
        if (args[0] === caminhoA && !capturou) {
            capturou = true;
            informarLimpeza();
            await limpezaLiberada;
        }
        return conteudo;
    });
    t.mock.method(fs, 'rename', async (...args) => {
        const resultado = await renomear(...args);
        if (args[1] === caminhoA) informarPublicacao();
        return resultado;
    });
    const outra = cenario.cache.consultar('B', async () => resposta);
    await limpezaCapturada;
    liberarColeta();
    // Sem exclusão, A termina aqui e B apaga seu arquivo novo. Com exclusão, B termina antes da gravação de A.
    await Promise.race([renovacaoPublicada, aguardar(100)]);
    liberarLimpeza();
    await Promise.all([renovacao, outra]);
    const replay = await cenario.cache.consultar('A', async () => { throw new Error('a renovação não pode ser apagada'); });
    assert.equal(replay.origem, 'HIT');
    assert.deepEqual(replay.resposta.corpo, { renovada: true });
});

/** Uma falha na limpeza não deve apagar registros válidos nem descartar a resposta fresca das fontes. */
test('falha de limpeza preserva o replay existente e libera a próxima publicação', async t => {
    const cenario = await preparar(t);
    await cenario.cache.consultar('A', async () => resposta);
    t.mock.method(console, 'warn', () => {});
    const leitura = t.mock.method(fs, 'readdir', async () => { throw Object.assign(new Error('negado'), { code: 'EACCES' }); });
    const fresca = { status: 200, corpo: { consulta: 'B' } };
    const retorno = await cenario.cache.consultar('B', async () => fresca);
    assert.equal(retorno.origem, 'BYPASS');
    assert.deepEqual(retorno.resposta, fresca);
    assert.equal((await cenario.cache.consultar('A', async () => { throw new Error('não deve consultar'); })).origem, 'HIT');
    leitura.mock.restore();
    assert.equal((await cenario.cache.consultar('B', async () => fresca)).origem, 'MISS');
});
