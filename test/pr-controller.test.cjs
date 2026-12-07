const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const controller = require('../dist/controllers/PRController');

const renavam = '00123456789';
const serviceUrl = 'https://www.detran.pr.gov.br/servicos/Transporte-e-Transito/Veiculos/Consultar-extrato-de-veiculo-0A30boka';
const permissaoNegada = {
    cause: null, stackTrace: null, message: 'Permissao negada',
    suppressed: [], localizedMessage: 'Permissao negada',
};

async function servidorLocal(t, app) {
    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(async () => {
        servidor.closeAllConnections();
        await new Promise(resolve => servidor.close(resolve));
    });
    return `http://127.0.0.1:${servidor.address().port}`;
}

async function portal(t, opcoes = {}) {
    const app = express();
    const visitas = [];
    app.use(express.json());
    app.post('/multas/pr', (req, res, next) => Promise.resolve(controller.pr.index(req, res)).catch(next));
    app.get('/consulta', (req, res) => {
        visitas.push({ caminho: req.path, parametros: req.query, headers: req.headers });
        if (opcoes.pendente) return;
        if (opcoes.desconectar) return req.socket.destroy();
        if (opcoes.redirect) return res.redirect(opcoes.status || 302, opcoes.redirect);
        res.status(opcoes.status || 200).type(opcoes.tipo || 'json').send(opcoes.resultado ?? permissaoNegada);
    });
    app.use((erro, req, res, next) => res.status(500).json({ message: 'Erro não tratado no controller.' }));
    const origem = await servidorLocal(t, app);
    const anterior = process.env.PR_URL;
    process.env.PR_URL = `${origem}/consulta`;
    t.after(() => {
        if (anterior === undefined) delete process.env.PR_URL;
        else process.env.PR_URL = anterior;
    });
    return {
        visitas,
        async consultar(entrada = { renavam }, headers = {}) {
            const resposta = await fetch(`${origem}/multas/pr`, {
                method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
                body: JSON.stringify(entrada),
            });
            return { status: resposta.status, dados: await resposta.json() };
        },
    };
}

/** Uma recusa do DETRAN não comprova ausência de multas nem invalida o token desta API. */
test('401 e 403 do DETRAN retornam 502 com orientação oficial, sem multas vazias', async t => {
    for (const status of [401, 403]) await t.test(String(status), async t => {
        const { consultar, visitas } = await portal(t, { status });
        const resultado = await consultar();
        assert.equal(resultado.status, 502);
        assert.equal(resultado.dados.code, 'PR_UPSTREAM_AUTH_REQUIRED');
        assert.equal(resultado.dados.service_url, serviceUrl);
        assert.match(resultado.dados.message, /token.*API/i);
        assert.equal(resultado.dados.multas, undefined);
        assert.equal(resultado.dados.error, undefined);
        assert.equal(visitas.length, 1);
    });
});

test('entradas inválidas retornam 400 antes de acessar o DETRAN', async t => {
    const { consultar, visitas } = await portal(t);
    for (const entrada of [undefined, null, 123456789, [], {}, '', '123', '123456789012', 'ABC123456', '123 456789']) {
        const resultado = await consultar({ renavam: entrada });
        assert.equal(resultado.status, 400, JSON.stringify(entrada));
        assert.equal(resultado.dados.code, 'PR_INVALID_INPUT');
    }
    assert.equal(visitas.length, 0);
});

test('scrap também rejeita tipos inválidos antes da rede', async t => {
    const { visitas } = await portal(t);
    for (const entrada of [undefined, null, 123456789, [], {}, '123']) {
        await assert.rejects(() => controller.pr.scrap(entrada), erro =>
            controller.descreverErroDetranPR(erro).code === 'PR_INVALID_INPUT');
    }
    assert.equal(visitas.length, 0);
});

/** A fixture verifica só compatibilidade do repasse; não documenta um extrato real do DETRAN. */
test('preserva JSON legado e envia RENAVAM normalizado sem credenciais do cliente', async t => {
    const { consultar, visitas } = await portal(t, { resultado: { fixtureLegada: { itens: ['teste'] } } });
    for (const entrada of [' 123456789 ', '0123456789', renavam]) {
        const resultado = await consultar({ renavam: entrada }, {
            token: 'token-local-secreto', Authorization: 'Bearer credencial-local', Cookie: 'sessao=privada',
        });
        assert.equal(resultado.status, 200);
        assert.deepEqual(resultado.dados, { fixtureLegada: { itens: ['teste'] } });
    }
    assert.equal(visitas.length, 3);
    for (const visita of visitas) {
        assert.equal(visita.caminho, '/consulta');
        assert.deepEqual({ ...visita.parametros }, { renavam: '00123456789' });
        assert.equal(visita.headers.authorization, undefined);
        assert.equal(visita.headers.cookie, undefined);
        assert.equal(visita.headers.token, undefined);
        assert.equal(visita.headers['access-control-allow-origin'], undefined);
    }
});

test('configuração ausente ou fora da origem permitida falha antes da coleta', async t => {
    const { consultar, visitas } = await portal(t);
    for (const url of [
        undefined, '', 'invalida', 'https://example.invalid/consulta',
        'http://www.wsutils.detran.pr.gov.br/consulta',
        'https://www.wsutils.detran.pr.gov.br.evil.invalid/consulta',
        'http://usuario:senha@127.0.0.1/consulta',
        'http://127.0.0.1/consulta?token=segredo', 'http://127.0.0.1/consulta#segredo',
        'http://192.168.1.1/consulta',
    ]) {
        if (url === undefined) delete process.env.PR_URL;
        else process.env.PR_URL = url;
        const resultado = await consultar();
        assert.equal(resultado.status, 500, String(url));
        assert.equal(resultado.dados.code, 'PR_CONFIG_ERROR');
        assert.equal(JSON.stringify(resultado.dados).includes('segredo'), false);
    }
    assert.equal(visitas.length, 0);
});

test('redirecionamentos não encaminham o RENAVAM para outro servidor', async t => {
    const destino = express();
    let visitasDestino = 0;
    destino.use((req, res) => { visitasDestino++; res.json({ fixtureLegada: true }); });
    const origemDestino = await servidorLocal(t, destino);
    for (const status of [302, 307]) await t.test(String(status), async t => {
        const { consultar, visitas } = await portal(t, { status, redirect: `${origemDestino}/receber?renavam=${renavam}` });
        const resultado = await consultar();
        assert.equal(resultado.status, 502);
        assert.equal(resultado.dados.code, 'PR_UPSTREAM_AUTH_REQUIRED');
        assert.equal(visitas.length, 1);
        assert.equal(visitasDestino, 0);
    });
});

test('HTML, JSON malformado e falhas disfarçadas de HTTP 200 não viram sucesso', async t => {
    const casos = [
        [{ tipo: 'html', resultado: '<html><input type="password"></html>' }, 'PR_INVALID_RESPONSE'],
        [{ resultado: '{json incompleto' }, 'PR_INVALID_RESPONSE'],
        [{ resultado: 'null' }, 'PR_INVALID_RESPONSE'],
        [{ resultado: '"texto em JSON"' }, 'PR_INVALID_RESPONSE'],
        [{ resultado: permissaoNegada }, 'PR_UPSTREAM_AUTH_REQUIRED'],
        [{ resultado: { message: 'Permissão negada' } }, 'PR_UPSTREAM_AUTH_REQUIRED'],
        [{ resultado: { error: 'Falha interna: segredo' } }, 'PR_INVALID_RESPONSE'],
        [{ resultado: { success: false, message: 'Indisponível: segredo' } }, 'PR_INVALID_RESPONSE'],
    ];
    for (const [opcoes, code] of casos) await t.test(JSON.stringify(opcoes), async t => {
        const { consultar } = await portal(t, opcoes);
        const resultado = await consultar();
        assert.equal(resultado.status, 502);
        assert.equal(resultado.dados.code, code);
        assert.equal(resultado.dados.multas, undefined);
        assert.equal(JSON.stringify(resultado.dados).includes('segredo'), false);
    });
});

test('falhas HTTP e conexão interrompida não expõem URL, RENAVAM ou detalhes internos', async t => {
    for (const opcoes of [{ status: 500, resultado: { error: `segredo ${renavam}` } }, { desconectar: true }]) {
        const { consultar } = await portal(t, opcoes);
        const resultado = await consultar();
        assert.equal(resultado.status, 502);
        assert.equal(resultado.dados.code, 'PR_UNAVAILABLE');
        assert.doesNotMatch(JSON.stringify(resultado.dados), /segredo|00123456789|127\.0\.0\.1|socket/i);
    }
});

test('interrompe respostas maiores que 2 MiB sem repassar o conteúdo', async t => {
    const { consultar } = await portal(t, { resultado: { excesso: 'x'.repeat(2 * 1024 * 1024) } });
    const resultado = await consultar();
    assert.equal(resultado.status, 502);
    assert.equal(resultado.dados.code, 'PR_UNAVAILABLE');
    assert.equal(resultado.dados.excesso, undefined);
});

test('consulta pendente termina em 504 em até 15 segundos sem repetir chamada', { timeout: 20000 }, async t => {
    const { consultar, visitas } = await portal(t, { pendente: true });
    const inicio = Date.now();
    const resultado = await consultar();
    assert.equal(resultado.status, 504);
    assert.equal(resultado.dados.code, 'PR_TIMEOUT');
    assert.ok(Date.now() - inicio < 18000);
    assert.equal(visitas.length, 1);
});
