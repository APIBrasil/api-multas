const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const routes = require('../dist/routes').default;

const veiculo = { placa: 'TST1C34', renavam: '00000000000' };
const token = 'token-local-do-teste-der-mg';

async function consultarDer(t, configurarPortal, placa = veiculo.placa) {
    const app = express();
    app.use(express.json());
    app.use(routes);
    app.get('/estadual', (req, res) => res.send('Faça login com sua conta Gov.br.'));
    configurarPortal(app, placa);

    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(() => new Promise(resolve => servidor.close(resolve)));
    const origem = `http://127.0.0.1:${servidor.address().port}`;
    process.env.NODE_ENV = 'production';
    process.env.TOKEN = token;
    process.env.MG_URL = `${origem}/estadual`;
    process.env.MG_DER_URL = `${origem}/der/#/consulta-autos`;

    const resposta = await fetch(`${origem}/multas/mg`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', token },
        body: JSON.stringify({ ...veiculo, placa, fonte: 'der' }),
    });
    return { status: resposta.status, dados: await resposta.json() };
}

function portalComConsulta(resultado, aoAbrir = '') {
    return (app, placa) => {
        app.get('/der/', (req, res) => res.send(`
            <h1>Consulta Auto de Infração 113200 - DER/MG</h1>
            <form hidden>
                <label>Placa <input name="placa" maxlength="7"></label>
                <label>Auto de Infração <input name="nrAuto" maxlength="11"></label>
                <label>Renavam <input name="renavam" maxlength="11"></label>
                <button type="submit" disabled>Consultar</button>
            </form>
            <main id="resultado"></main>
            <script type="module">
                const form = document.querySelector('form');
                ${aoAbrir}
                form.hidden = false;
                form.oninput = () => {
                    form.querySelector('button').disabled = !(form.elements.placa.value && form.elements.renavam.value);
                };
                form.onsubmit = async evento => {
                    evento.preventDefault();
                    const resposta = await fetch('/der/resultado', {
                        method: 'POST',
                        body: new URLSearchParams(new FormData(form)),
                    });
                    document.querySelector('#resultado').innerHTML = await resposta.text();
                };
            </script>
        `));
        app.post('/der/resultado', express.urlencoded({ extended: false }), (req, res) => {
            if (req.body.placa !== placa || req.body.renavam !== veiculo.renavam) {
                return res.status(422).send('O formulário recebeu identificadores incorretos.');
            }
            res.send(resultado);
        });
    };
}

test('fonte DER com portal indisponível devolve erro sem sugerir ausência de autuações', async t => {
    const { status, dados } = await consultarDer(t, app => {
        app.get('/der/', (req, res) => res.status(502).send('Serviço do DER indisponível'));
    });

    assert.equal(status, 502);
    assert.equal(dados.code, 'DER_MG_PORTAL_UNAVAILABLE');
    assert.equal(dados.autos, undefined);
});

for (const [controle, html, code] of [
    ['login', '<h1>Faça login com sua conta Gov.br</h1>', 'DER_MG_LOGIN_REQUIRED'],
    ['CAPTCHA', '<iframe title="reCAPTCHA" src="/recaptcha/controle"></iframe>', 'DER_MG_CAPTCHA_REQUIRED'],
]) {
    test(`fonte DER informa o bloqueio quando o portal exige ${controle}`, async t => {
        const { status, dados } = await consultarDer(t, app => {
            app.get('/der/', (req, res) => res.send(html));
            app.get('/recaptcha/controle', (req, res) => res.send('Confirme que você é humano.'));
        });

        assert.equal(status, 503);
        assert.equal(dados.code, code);
        assert.equal(dados.autos, undefined);
    });
}

test('fonte DER interrompe o envio se o CAPTCHA surgir durante o preenchimento', async t => {
    let envios = 0;
    const { status, dados } = await consultarDer(t, app => {
        app.get('/der/', (req, res) => res.send(`
            <form action="/der/resultado" method="post" oninput="document.querySelector('#captcha').hidden = false">
                <input name="placa"><input name="renavam">
                <label id="captcha" hidden>Confirme que você é humano</label>
                <button type="submit">Consultar</button>
            </form>
        `));
        app.post('/der/resultado', (req, res) => {
            envios++;
            res.send('<p id="captcha">Confirme que você é humano</p>');
        });
    });

    assert.equal(envios, 0);
    assert.equal(status, 503);
    assert.equal(dados.code, 'DER_MG_CAPTCHA_REQUIRED');
});

function cartao(placa) {
    return `
        <article>
            <div><div>Data da Infração</div><p>01/03/2025</p></div>
            <div><div>Auto da Infração</div><p>TESTE000001</p></div>
            <div><div>TIP.</div><p>99999</p></div>
            <div><div>Descrição</div><p>Infração fictícia</p></div>
            <div><div>Placa</div><p>${placa}</p></div>
            <div><div>Valor</div><p>R$ 1.234,56</p></div>
            <div><div>Local</div><p>Rodovia de teste</p></div>
            <h3>Data de Publicação no D.O.</h3>
            <div><div>Autuação</div><p>08/03/2025</p></div>
            <div><div>Penalidade</div><p>15/05/2025</p></div>
        </article>
    `;
}

test('fonte DER retorna os campos do auto e informa o alcance da consulta', async t => {
    const { status, dados } = await consultarDer(t, portalComConsulta(cartao('TST1C34')));

    assert.equal(status, 200);
    assert.equal(dados.fonte, 'DER-MG');
    assert.match(dados.cobertura, /113200/);
    assert.match(dados.cobertura, /(?:5|cinco) anos/i);
    assert.deepEqual(dados.autos, [{
        numero_auto: 'TESTE000001',
        data_infracao: '01/03/2025',
        tipificacao: '99999',
        descricao: 'Infração fictícia',
        placa: 'TST1C34',
        valor: 1234.56,
        local: 'Rodovia de teste',
        publicacao_autuacao: '08/03/2025',
        publicacao_penalidade: '15/05/2025',
    }]);
});

test('fonte DER preserva o auto local quando o navegador bloqueia telemetria de outra origem', async t => {
    let telemetriaRecebida = 0;
    const { status, dados } = await consultarDer(t, (app, placa) => {
        app.get('/telemetria', (req, res) => {
            telemetriaRecebida++;
            res.sendStatus(204);
        });
        const telemetria = `await fetch('http://localhost:' + location.port + '/telemetria').catch(() => {});`;
        portalComConsulta(cartao(placa), telemetria)(app, placa);
    });

    assert.equal(status, 200);
    assert.equal(telemetriaRecebida, 0);
    assert.equal(dados.autos.length, 1);
    assert.equal(dados.autos[0].numero_auto, 'TESTE000001');
});

for (const [solicitada, publicada] of [['TST1C34', 'TST1234'], ['TST1234', 'TST1C34']]) {
    test(`fonte DER associa a placa consultada ${solicitada} à equivalente publicada ${publicada}`, async t => {
        const { status, dados } = await consultarDer(t, portalComConsulta(cartao(publicada)), solicitada);

        assert.equal(status, 200);
        assert.equal(dados.autos.length, 1);
        assert.equal(dados.autos[0].placa, publicada);
        assert.equal(dados.autos[0].numero_auto, 'TESTE000001');
    });
}

for (const divergente of ['TST1334', 'TST1235']) {
    test(`fonte DER rejeita resultado que mistura a placa equivalente e a divergente ${divergente}`, async t => {
        const resultado = cartao('TST1234') + cartao(divergente);
        const { status, dados } = await consultarDer(t, portalComConsulta(resultado));

        assert.equal(status, 502);
        assert.equal(dados.code, 'DER_MG_PORTAL_CHANGED');
        assert.equal(dados.autos, undefined);
    });
}

test('fonte DER aceita lista vazia após confirmação explícita da consulta', async t => {
    const { status, dados } = await consultarDer(t, portalComConsulta('<p>Nenhum auto de infração encontrado.</p>'));

    assert.equal(status, 200);
    assert.equal(dados.fonte, 'DER-MG');
    assert.deepEqual(dados.autos, []);
});

test('reconhece o aviso de consulta sem autos que o DER exibe para o veículo informado', async t => {
    const { status, dados } = await consultarDer(t, portalComConsulta('<p>Nenhum auto de infração encontrado para o veículo informado</p>'));
    assert.equal(status, 200);
    assert.deepEqual(dados.autos, []);
});
