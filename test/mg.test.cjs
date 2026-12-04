const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const routes = require('../dist/routes').default;

const veiculo = { placa: 'TST0000', renavam: '00000000000' };
const token = 'token-local-do-teste-mg';
const linkConsulta = '<a href="/consulta" title="multas vinculadas ao veículo">multas vinculadas ao veículo</a>';
const semMultas = '<p>Nenhuma multa encontrada para este veículo.</p>';

// A página de instruções e o resultado vazio têm consequências diferentes para quem consulta.
async function consultarMg(t, configurarPortal) {
    const app = express();
    app.use(express.json());
    app.use(routes);
    configurarPortal(app);

    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(() => new Promise(resolve => servidor.close(resolve)));
    const origem = `http://127.0.0.1:${servidor.address().port}`;
    process.env.MG_URL = `${origem}/inicio`;
    process.env.TOKEN = token;
    process.env.NODE_ENV = 'production';

    const resposta = await fetch(`${origem}/multas/mg`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', token },
        body: JSON.stringify({ ...veiculo, fonte: 'detran' }),
    });
    return { status: resposta.status, dados: await resposta.json() };
}

function portalComFormulario(resultado) {
    return app => {
        app.get('/inicio', (req, res) => res.send(linkConsulta));
        app.get('/consulta', (req, res) => res.send(`
            <form action="/resultado" method="post">
                <label>Placa <input id="placa" name="placa"></label>
                <label>Renavam <input id="renavam" name="renavam"></label>
                <button type="submit">Consultar</button>
            </form>
            <form action="/buscar"><button type="submit">Buscar no site</button></form>
        `));
        app.post('/resultado', express.urlencoded({ extended: false }), (req, res) => {
            if (req.body.placa !== veiculo.placa || req.body.renavam !== veiculo.renavam) {
                return res.status(422).send('Identificadores de teste ausentes ou incorretos.');
            }
            res.send(resultado);
        });
    };
}

test('instruções de login Gov.br retornam o endereço oficial para continuar a consulta', async t => {
    const { status, dados } = await consultarMg(t, app => {
        app.get('/inicio', (req, res) => res.send(`
            <h1>Emitir extrato de multas</h1>
            <p>Para consultar as ${linkConsulta}, faça login com sua conta Gov.br.</p>
        `));
        app.get('/consulta', (req, res) => res.send('<h1>Entrar com Gov.br</h1>'));
    });

    assert.equal(status, 503);
    assert.equal(dados.code, 'MG_LOGIN_REQUIRED');
    const servico = new URL(dados.service_url);
    assert.equal(servico.protocol, 'https:');
    assert.match(servico.hostname, /(^|\.)mg\.gov\.br$/);
    assert.equal(dados.multas, undefined);
});

test('página desconhecida retorna erro do portal', async t => {
    const { status, dados } = await consultarMg(t, app => {
        app.get('/inicio', (req, res) => res.send('<h1>Portal de serviços de trânsito</h1>'));
    });

    assert.equal(status, 502);
    assert.equal(dados.code, 'MG_PORTAL_CHANGED');
    assert.equal(dados.multas, undefined);
});

test('consulta envia o formulário do veículo e retorna a multa com valor decimal', async t => {
    const { status, dados } = await consultarMg(t, portalComFormulario(`
        <table>
            <thead><tr><th>Sequência</th><th>Processo</th><th>Descrição</th><th>Local</th><th>Valor</th></tr></thead>
            <tbody><tr><td>1</td><td>TESTE-001</td><td>Infração fictícia</td><td>Rua de Teste</td><td>R$ 1.234,56</td></tr></tbody>
        </table>
    `));

    assert.equal(status, 200);
    assert.deepEqual(dados, {
        ...veiculo,
        multas: [{ sequencia: '1', processo: 'TESTE-001', descricao: 'Infração fictícia', local: 'Rua de Teste', valor: 1234.56 }],
    });
});

test('resultado explícito sem multas após a submissão retorna lista vazia', async t => {
    const { status, dados } = await consultarMg(t, portalComFormulario(semMultas));

    assert.equal(status, 200);
    assert.deepEqual(dados.multas, []);
    assert.equal(dados.placa, veiculo.placa);
    assert.equal(dados.renavam, veiculo.renavam);
});

test('aviso de lista vazia antes da submissão não comprova ausência de multas', async t => {
    const { status, dados } = await consultarMg(t, app => {
        app.get('/inicio', (req, res) => res.send(semMultas));
    });

    assert.equal(status, 502);
    assert.equal(dados.code, 'MG_PORTAL_CHANGED');
    assert.equal(dados.multas, undefined);
});
