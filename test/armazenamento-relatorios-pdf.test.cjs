const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { test } = require('node:test');
const modulo = require.resolve('../dist/utils/armazenamentoRelatoriosPdf');
const { publicarRelatorioPdf, lerRelatorioPdf, relatorioPdfDisponivel } = require(modulo);
const executar = promisify(execFile);
const validadeMs = 24 * 60 * 60 * 1000;

async function prepararPasta(t) {
    const pasta = await fs.mkdtemp(path.join(tmpdir(), 'api-multas-relatorios-'));
    const anteriores = Object.fromEntries(['PDF_STORAGE_DIR', 'PUBLIC_BASE_URL', 'PORT'].map(nome => [nome, process.env[nome]]));
    process.env.PDF_STORAGE_DIR = pasta;
    process.env.PUBLIC_BASE_URL = 'https://api.exemplo.test';
    process.env.PORT = '2222';
    t.after(async () => {
        for (const [nome, valor] of Object.entries(anteriores)) {
            if (valor === undefined) delete process.env[nome];
            else process.env[nome] = valor;
        }
        const destino = path.resolve(pasta);
        assert.equal(path.dirname(destino), path.resolve(tmpdir()));
        assert.ok(path.basename(destino).startsWith('api-multas-relatorios-'));
        await fs.rm(destino, { recursive: true, force: true });
    });
    return pasta;
}

function obterId(url) {
    const resultado = /\/relatorios\/([a-f0-9]{48})\.pdf$/.exec(new URL(url).pathname);
    assert.ok(resultado, 'URL pública deve conter apenas o identificador opaco do relatório');
    return resultado[1];
}

/** Uma URL só pode ser entregue depois que todos os bytes do PDF estiverem disponíveis em disco. */
test('publica URL HTTP com PDF completo em disco e recupera os mesmos bytes', async t => {
    const pasta = await prepararPasta(t);
    assert.equal(typeof publicarRelatorioPdf, 'function');
    assert.equal(typeof lerRelatorioPdf, 'function');
    const arquivo = Buffer.from('%PDF-1.7\nConteúdo sintético da consulta.\n%%EOF');
    const url = await publicarRelatorioPdf(arquivo);
    assert.match(url, /^https:\/\/api\.exemplo\.test\/relatorios\/[a-f0-9]{48}\.pdf$/);
    assert.doesNotMatch(url, /base64|data:/);
    const id = obterId(url);
    assert.deepEqual(await fs.readFile(path.join(pasta, id + '.pdf')), arquivo);
    assert.deepEqual(await lerRelatorioPdf(id), arquivo);
});

/** Reiniciar o processo não pode invalidar uma URL publicada que ainda está dentro da validade. */
test('permite ler o relatório em outro processo sem depender de memória compartilhada', async t => {
    await prepararPasta(t);
    const arquivo = Buffer.from('%PDF-1.7\nPersistência entre processos.\n%%EOF');
    const id = obterId(await publicarRelatorioPdf(arquivo));
    const programa = "require(process.argv[1]).lerRelatorioPdf(process.argv[2]).then(arquivo => { if (!arquivo) process.exitCode = 2; else process.stdout.write(arquivo); }).catch(() => { process.exitCode = 1; });";
    const { stdout } = await executar(process.execPath, ['-e', programa, modulo, id], { encoding: 'buffer', env: { ...process.env } });
    assert.deepEqual(stdout, arquivo);
});

/** Consultas simultâneas não podem sobrescrever ou misturar relatórios de veículos diferentes. */
test('publicações concorrentes têm URLs distintas e conteúdo isolado', async t => {
    await prepararPasta(t);
    const arquivos = Array.from({ length: 12 }, (_, indice) => Buffer.from('%PDF-1.7\nConsulta ' + indice + '\n' + String(indice).repeat(20000)));
    const urls = await Promise.all(arquivos.map(arquivo => publicarRelatorioPdf(arquivo)));
    assert.equal(new Set(urls).size, arquivos.length);
    for (const [indice, url] of urls.entries()) assert.deepEqual(await lerRelatorioPdf(obterId(url)), arquivos[indice]);
});

/** A validade depende do arquivo persistido, inclusive depois de reinício, sem timer em memória. */
test('retorna null para relatório inexistente ou expirado e mantém o recente legível', async t => {
    const pasta = await prepararPasta(t);
    const antigo = obterId(await publicarRelatorioPdf(Buffer.from('antigo')));
    const recente = obterId(await publicarRelatorioPdf(Buffer.from('recente')));
    const dataAntiga = new Date(Date.now() - validadeMs - 5000);
    await fs.utimes(path.join(pasta, antigo + '.pdf'), dataAntiga, dataAntiga);
    assert.equal(await lerRelatorioPdf(antigo), null);
    assert.equal(await lerRelatorioPdf('0'.repeat(48)), null);
    assert.deepEqual(await lerRelatorioPdf(recente), Buffer.from('recente'));
});

/** Conferir um replay não deve carregar todos os bytes do PDF para saber se o link ainda existe. */
test('disponibilidade confirma o PDF recente sem ler seu conteúdo', async t => {
    await prepararPasta(t);
    assert.equal(typeof relatorioPdfDisponivel, 'function');
    const id = obterId(await publicarRelatorioPdf(Buffer.from('relatório disponível')));
    t.mock.method(fs, 'readFile', async () => { throw new Error('A disponibilidade não deve ler os bytes do PDF'); });
    assert.equal(await relatorioPdfDisponivel(id), true);
});

/** O cache não pode reutilizar uma URL vencida, inexistente ou que corresponda a um diretório. */
test('disponibilidade recusa IDs inválidos, PDFs ausentes ou expirados e diretórios', async t => {
    const pasta = await prepararPasta(t);
    assert.equal(typeof relatorioPdfDisponivel, 'function');
    const expirado = obterId(await publicarRelatorioPdf(Buffer.from('relatório expirado')));
    const dataAntiga = new Date(Date.now() - validadeMs - 5000);
    await fs.utimes(path.join(pasta, expirado + '.pdf'), dataAntiga, dataAntiga);
    const diretorio = 'd'.repeat(48);
    await fs.mkdir(path.join(pasta, diretorio + '.pdf'));
    for (const id of ['', '../privado', 'A'.repeat(48), '0'.repeat(48), expirado, diretorio]) {
        assert.equal(await relatorioPdfDisponivel(id), false, id);
    }
});

/** Falhas de acesso ao disco não significam que o relatório expirou ou foi removido. */
test('disponibilidade propaga erros de inspeção diferentes de ENOENT', async t => {
    await prepararPasta(t);
    assert.equal(typeof relatorioPdfDisponivel, 'function');
    const id = obterId(await publicarRelatorioPdf(Buffer.from('relatório inacessível')));
    t.mock.method(fs, 'lstat', async () => { throw Object.assign(new Error('Acesso negado'), { code: 'EACCES' }); });
    await assert.rejects(relatorioPdfDisponivel(id), { code: 'EACCES' });
});

/** Entradas externas não podem selecionar caminhos, extensões ou identificadores fora do formato publicado. */
test('IDs inválidos não leem arquivos fora do armazenamento', async t => {
    const pasta = await prepararPasta(t);
    await fs.writeFile(path.join(pasta, 'privado.txt'), 'não é relatório');
    for (const id of ['', '../privado.txt', '..\\privado.txt', '/etc/passwd', '%2e%2e%2fprivado', 'a'.repeat(47), 'a'.repeat(49), 'A'.repeat(48), 'a'.repeat(48) + '.pdf']) {
        assert.equal(await lerRelatorioPdf(id), null, id);
    }
});

/** A limpeza só pode remover PDFs expirados criados neste formato, sem percorrer subdiretórios. */
test('limpa apenas PDFs expirados com identificador exato e preserva arquivos não relacionados', async t => {
    const pasta = await prepararPasta(t);
    const expirado = 'a'.repeat(48) + '.pdf';
    const recente = 'b'.repeat(48) + '.pdf';
    const diretorio = 'c'.repeat(48) + '.pdf';
    const preservados = ['leia-me.pdf', 'd'.repeat(48) + '.txt', 'E'.repeat(48) + '.pdf'];
    const dataAntiga = new Date(Date.now() - validadeMs - 5000);
    for (const nome of [expirado, ...preservados]) {
        await fs.writeFile(path.join(pasta, nome), nome);
        await fs.utimes(path.join(pasta, nome), dataAntiga, dataAntiga);
    }
    await fs.writeFile(path.join(pasta, recente), 'recente');
    await fs.mkdir(path.join(pasta, diretorio));
    await fs.writeFile(path.join(pasta, diretorio, expirado), 'arquivo interno');
    await fs.utimes(path.join(pasta, diretorio), dataAntiga, dataAntiga);
    await publicarRelatorioPdf(Buffer.from('novo'));
    await assert.rejects(fs.stat(path.join(pasta, expirado)), { code: 'ENOENT' });
    for (const nome of preservados) assert.equal(await fs.readFile(path.join(pasta, nome), 'utf8'), nome);
    assert.equal(await fs.readFile(path.join(pasta, recente), 'utf8'), 'recente');
    assert.equal(await fs.readFile(path.join(pasta, diretorio, expirado), 'utf8'), 'arquivo interno');
});

/** A origem pública vem da configuração explícita, preservando prefixo e mudanças posteriores ao import. */
test('preserva prefixo da URL e lê base e porta em runtime', async t => {
    await prepararPasta(t);
    for (const base of ['https://api.exemplo.test/v1', 'https://api.exemplo.test/v1/']) {
        process.env.PUBLIC_BASE_URL = base;
        const url = await publicarRelatorioPdf(Buffer.from('prefixo'));
        assert.match(url, /^https:\/\/api\.exemplo\.test\/v1\/relatorios\/[a-f0-9]{48}\.pdf$/);
    }
    delete process.env.PUBLIC_BASE_URL;
    const local = await publicarRelatorioPdf(Buffer.from('local'));
    assert.match(local, /^http:\/\/localhost:2222\/relatorios\/[a-f0-9]{48}\.pdf$/);
    delete process.env.PORT;
    assert.match(await publicarRelatorioPdf(Buffer.from('padrão')), /^http:\/\/localhost:3000\/relatorios\/[a-f0-9]{48}\.pdf$/);
});

/** Base inválida deve falhar antes de publicar um arquivo com endereço inseguro ou inutilizável. */
test('rejeita URL base sem HTTP(S), com credencial, query ou fragmento antes de gravar', async t => {
    const pasta = await prepararPasta(t);
    for (const base of ['inválida', 'ftp://api.exemplo.test', 'https://usuario:senha@api.exemplo.test', 'https://api.exemplo.test/?busca=1', 'https://api.exemplo.test/#trecho', 'https://api.exemplo.test/?', 'https://api.exemplo.test/#']) {
        process.env.PUBLIC_BASE_URL = base;
        await assert.rejects(publicarRelatorioPdf(Buffer.from('não publicar')), /PUBLIC_BASE_URL/, base);
    }
    assert.deepEqual(await fs.readdir(pasta), []);
});

/** Falhas de disco não podem ser transformadas em URL de sucesso ou relatório inexistente. */
test('propaga falhas de escrita, leitura e limpeza que não sejam ENOENT concorrente', async t => {
    const pasta = await prepararPasta(t);
    const id = obterId(await publicarRelatorioPdf(Buffer.from('arquivo')));
    const leitura = t.mock.method(fs, 'readFile', async () => { throw Object.assign(new Error('Falha de leitura'), { code: 'EACCES' }); });
    await assert.rejects(lerRelatorioPdf(id), { code: 'EACCES' });
    leitura.mock.restore();
    const dataAntiga = new Date(Date.now() - validadeMs - 5000);
    await fs.utimes(path.join(pasta, id + '.pdf'), dataAntiga, dataAntiga);
    const limpeza = t.mock.method(fs, 'unlink', async () => { throw Object.assign(new Error('Falha de limpeza'), { code: 'EACCES' }); });
    await assert.rejects(publicarRelatorioPdf(Buffer.from('novo')), { code: 'EACCES' });
    limpeza.mock.restore();
    process.env.PDF_STORAGE_DIR = path.join(pasta, 'ocupado');
    await fs.writeFile(process.env.PDF_STORAGE_DIR, 'não é diretório');
    await assert.rejects(publicarRelatorioPdf(Buffer.from('novo')));
});

/** Outra publicação pode remover o mesmo expirado entre a listagem e a exclusão. */
test('tolera ENOENT concorrente na limpeza e na leitura de um relatório', async t => {
    const pasta = await prepararPasta(t);
    const id = obterId(await publicarRelatorioPdf(Buffer.from('arquivo')));
    const dataAntiga = new Date(Date.now() - validadeMs - 5000);
    await fs.utimes(path.join(pasta, id + '.pdf'), dataAntiga, dataAntiga);
    const excluir = fs.unlink;
    const limpeza = t.mock.method(fs, 'unlink', async arquivo => {
        await excluir(arquivo);
        throw Object.assign(new Error('Arquivo removido por outra publicação'), { code: 'ENOENT' });
    });
    const novo = obterId(await publicarRelatorioPdf(Buffer.from('novo')));
    limpeza.mock.restore();
    const leitura = t.mock.method(fs, 'readFile', async () => { throw Object.assign(new Error('Arquivo removido'), { code: 'ENOENT' }); });
    assert.equal(await lerRelatorioPdf(novo), null);
    leitura.mock.restore();
});
