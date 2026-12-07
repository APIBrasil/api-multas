const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtemp, rm, utimes } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, dirname, basename } = require('node:path');
const { test } = require('node:test');
const express = require('express');
const armazenamento = require('../dist/utils/armazenamentoRelatoriosPdf');
const routes = require('../dist/routes').default;

async function abrirApi(t) {
    const diretorio = await mkdtemp(join(tmpdir(), 'api-multas-download-'));
    const envAnterior = { PDF_STORAGE_DIR: process.env.PDF_STORAGE_DIR, PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL };
    const app = express();
    app.use(routes);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origem = `http://127.0.0.1:${server.address().port}`;
    process.env.PDF_STORAGE_DIR = diretorio;
    process.env.PUBLIC_BASE_URL = origem;
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        for (const [chave, valor] of Object.entries(envAnterior)) {
            if (valor === undefined) delete process.env[chave];
            else process.env[chave] = valor;
        }
        assert.equal(dirname(diretorio), tmpdir());
        await rm(diretorio, { recursive: true, force: true });
    });
    return { origem, diretorio };
}

/** Links compartilháveis devem abrir exatamente seu arquivo, sem expor o token da API. */
test('downloads simultâneos preservam os arquivos e abrem sem autenticação', async t => {
    await abrirApi(t);
    const arquivos = [Buffer.from('%PDF-1.7\nveiculo A'), Buffer.from('%PDF-1.7\nveiculo B')];
    const urls = await Promise.all(arquivos.map(arquivo => armazenamento.publicarRelatorioPdf(arquivo)));
    assert.notEqual(urls[0], urls[1]);
    await Promise.all(urls.map(async (url, indice) => {
        const resposta = await fetch(url);
        assert.equal(resposta.status, 200);
        assert.equal(resposta.headers.get('content-type'), 'application/pdf');
        assert.equal(resposta.headers.get('content-disposition'), 'inline; filename="consulta-veicular.pdf"');
        assert.equal(resposta.headers.get('cache-control'), 'private, no-store');
        assert.equal(resposta.headers.get('x-content-type-options'), 'nosniff');
        assert.deepEqual(Buffer.from(await resposta.arrayBuffer()), arquivos[indice]);
    }));
});

/** Um link vencido ou inventado não pode entregar dados nem revelar o caminho do arquivo. */
test('relatório expirado, ID inválido e tentativa de caminho respondem 404', async t => {
    const { origem, diretorio } = await abrirApi(t);
    const url = await armazenamento.publicarRelatorioPdf(Buffer.from('%PDF-1.7\nexpirado'));
    const vencido = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await utimes(join(diretorio, basename(new URL(url).pathname)), vencido, vencido);
    for (const destino of [url, `${origem}/relatorios/${'a'.repeat(48)}.pdf`, `${origem}/relatorios/invalido.pdf`, `${origem}/relatorios/..%2F..%2F.env.pdf`]) {
        const resposta = await fetch(destino);
        assert.equal(resposta.status, 404);
        assert.deepEqual(await resposta.json(), { code: 'PDF_NOT_FOUND', message: 'Relatório não encontrado ou expirado.' });
    }
});

/** Falhas de disco devem encerrar a requisição sem vazar caminhos ou detalhes internos. */
test('falha de leitura responde 500 sem expor detalhes do armazenamento', async t => {
    const { origem } = await abrirApi(t);
    t.mock.method(armazenamento, 'lerRelatorioPdf', async () => { throw new Error('caminho privado: acesso negado'); });
    const resposta = await fetch(`${origem}/relatorios/${'b'.repeat(48)}.pdf`);
    assert.equal(resposta.status, 500);
    assert.deepEqual(await resposta.json(), { code: 'PDF_DOWNLOAD_FAILED', message: 'Não foi possível abrir o relatório PDF. Tente novamente.' });
});
