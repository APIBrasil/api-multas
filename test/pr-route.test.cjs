const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const routes = require('../dist/routes').default;
const { pr } = require('../dist/controllers/PRController');

/** A autenticação local deve impedir consultas externas antes de validar o veículo. */
test('rota PR exige token da API e mantém o contrato com somente RENAVAM', async t => {
    const anterior = process.env.TOKEN;
    process.env.TOKEN = 'token-local-pr-teste';
    t.after(() => {
        if (anterior === undefined) delete process.env.TOKEN;
        else process.env.TOKEN = anterior;
    });
    const coletor = t.mock.method(pr, 'scrap', async () => ({ fixtureLegada: true }));
    const app = express();
    app.use(express.json());
    app.use(routes);
    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(async () => {
        servidor.closeAllConnections();
        await new Promise(resolve => servidor.close(resolve));
    });
    const url = `http://127.0.0.1:${servidor.address().port}/multas/pr`;
    async function consultar(token) {
        const resposta = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(token && { token }) },
            body: JSON.stringify({ renavam: '00123456789' }),
        });
        return { status: resposta.status, dados: await resposta.json() };
    }

    assert.deepEqual(await consultar(), { status: 401, dados: { message: 'Token is required' } });
    assert.deepEqual(await consultar('incorreto'), { status: 401, dados: { message: 'Token is not valid' } });
    assert.equal(coletor.mock.callCount(), 0);
    assert.deepEqual(await consultar(process.env.TOKEN), { status: 200, dados: { fixtureLegada: true } });
    assert.equal(coletor.mock.callCount(), 1);
    assert.deepEqual(coletor.mock.calls[0].arguments, ['00123456789']);
});
