const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
let coletor;
try { coletor = require('../dist/utils/multasSitBA'); } catch (erro) {
    if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

const placa = 'TST1C34';
const renavam = '00123456789';

function formulario(id) {
    return `<form method="post" action="/smt/consulta.action;jsessionid=${id}">
        <input name="veiculo.nuRenavam"><input name="veiculo.nuPlaca">
        <input name="acao" type="submit" value="Consultar">
        <input name="struts.token.name" type="hidden" value="token">
        <input name="token" type="hidden" value="csrf-${id}"></form>`;
}

function nadaConsta(p = placa, r = renavam) {
    return `<div id="main"><div class="nadaConsta"><div class="tituloNadaConsta">Nada Consta</div>
        <div class="textoNadaConsta">Até a presente data, nada consta para RENAVAM <b>${r.replace(/^0+/, '')}</b>
        e Placa <b>${p}</b> Notificação de Autuação de Infração de Trânsito e Notificação de Imposição de Penalidade
        emitida pela SIT - Superintendência de Infraestrutura de Transportes da Bahia.
        <br> Caso haja dúvidas, entre em contato conosco:</div></div></div>`;
}

const processando = '<meta http-equiv="refresh" content="0"><div id="main">Aguarde, estamos processando sua consulta.</div>';

async function portal(t, opcoes = {}) {
    const app = express();
    const visitas = [];
    const sessoes = new Map();
    let sequencia = 0;
    app.use(express.urlencoded({ extended: false }));
    app.use((req, res, next) => { visitas.push({ metodo: req.method, caminho: req.path, corpo: req.body }); next(); });
    app.get('/smt/home.action', (req, res) => {
        const id = `anon${++sequencia}`;
        sessoes.set(id, null);
        res.cookie('JSESSIONID', id, { httpOnly: true, path: '/smt' });
        res.type('html').send(opcoes.formulario ?? formulario(id));
    });
    app.use('/smt', (req, res) => {
        const id = /(?:^|; )JSESSIONID=([^;]+)/.exec(req.headers.cookie || '')?.[1];
        if (!sessoes.has(id) || req.path !== `/consulta.action;jsessionid=${id}`) return res.sendStatus(403);
        if (req.method === 'POST') {
            if (req.body['struts.token.name'] !== 'token' || req.body.token !== `csrf-${id}` || req.body.acao !== 'Consultar') return res.sendStatus(403);
            sessoes.set(id, { placa: req.body['veiculo.nuPlaca'], renavam: req.body['veiculo.nuRenavam'] });
            if (opcoes.redirect) return res.redirect(opcoes.redirect);
            return res.type('html').send(opcoes.processando ?? processando);
        }
        const veiculo = sessoes.get(id);
        if (!veiculo) return res.sendStatus(401);
        res.status(opcoes.status || 200).type(opcoes.tipo || 'html').send(opcoes.resultado ?? nadaConsta(veiculo.placa, veiculo.renavam));
    });
    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const anterior = process.env.SIT_BA_URL;
    process.env.SIT_BA_URL = `http://127.0.0.1:${servidor.address().port}/smt/`;
    t.after(async () => {
        if (anterior === undefined) delete process.env.SIT_BA_URL;
        else process.env.SIT_BA_URL = anterior;
        servidor.closeAllConnections();
        await new Promise(resolve => servidor.close(resolve));
    });
    return { visitas, consultar: (p = placa, r = renavam) => {
        assert.equal(typeof coletor?.multasSitBA?.consultar, 'function', 'O adaptador público SIT-BA deve estar disponível.');
        return coletor.multasSitBA.consultar(p, r);
    } };
}

/** A sessão anônima e o CSRF vinculam o resultado ao veículo; uma tela intermediária não significa zero multas. */
test('confirma nada consta da SIT somente após consulta e atualização da mesma sessão', async t => {
    const { consultar, visitas } = await portal(t);
    assert.deepEqual(await consultar('tst-1c34'), { fonte: 'SIT-BA', ocorrencias: [], quantidade: 0, totalAPagarConhecido: 0 });
    assert.deepEqual(visitas.map(v => `${v.metodo} ${v.caminho}`), [
        'GET /smt/home.action', 'POST /smt/consulta.action;jsessionid=anon1', 'GET /smt/consulta.action;jsessionid=anon1',
    ]);
    assert.equal(visitas[1].corpo['veiculo.nuRenavam'], renavam);
});

/** Um bloco negativo misturado com conteúdo adicional não comprova consulta completa. */
test('recusa conteúdo contraditório junto de uma declaração de nada consta', async t => {
    const resultado = nadaConsta().replace('<div id="main">', '<div id="main"><div>Consulta parcial: existem infrações não carregadas.</div>');
    const { consultar } = await portal(t, { resultado });
    await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_INVALID_RESPONSE');
});

test('aceita hífen oficial na placa antiga e zeros à esquerda omitidos no Renavam', async t => {
    const { consultar } = await portal(t, { resultado: nadaConsta('TST-1234') });
    assert.equal((await consultar('TST1234')).quantidade, 0);
});

/** O portal real usa content="1;", que atualiza a URL atual sem indicar outro destino. */
test('aceita o meta-refresh real com ponto e vírgula final', async t => {
    const { consultar } = await portal(t, { processando: processando.replace('content="0"', 'content="1;"') });
    assert.equal((await consultar()).quantidade, 0);
});

/** Uma sessão compartilhada poderia devolver o resultado de outro veículo em consultas simultâneas. */
test('isola sessões e CSRF de consultas simultâneas', async t => {
    const { consultar } = await portal(t);
    const resultados = await Promise.all([consultar(), consultar('ABC1D23', '00987654321')]);
    assert.deepEqual(resultados.map(r => r.quantidade), [0, 0]);
});

test('recusa placa divergente ou Renavam divergente sem converter identidade em número', async t => {
    for (const resultado of [nadaConsta('ABC1D23'), nadaConsta(placa, '00987654321'), nadaConsta(placa, '123456789999')]) {
        await t.test(resultado.includes('ABC1D23') ? 'placa' : resultado.includes('9999') ? 'Renavam longo' : 'Renavam diferente', async t => {
            const { consultar } = await portal(t, { resultado });
            await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_INVALID_RESPONSE');
        });
    }
});

/** Não existe amostra positiva validada; um valor nominal de HTML desconhecido não pode virar saldo nem zero. */
test('rejeita formatos positivos, páginas vazias e declarações incompletas', async t => {
    const casos = {
        positivo: `<div id="main">Placa ${placa} Renavam ${renavam}<table><tr><th>AIT</th><th>Valor</th></tr><tr><td>AIT123</td><td>R$ 195,23</td></tr></table></div>`,
        vazio: '<html><body></body></html>',
        fraseSolta: `Nada consta para ${placa} ${renavam}`,
        semAutoridade: nadaConsta().replace('emitida pela SIT', 'emitida por outro órgão'),
        semIdentidade: nadaConsta().replace(`<b>${placa}</b>`, placa),
        duplicado: nadaConsta() + nadaConsta(),
        processamentoIncompleto: '<div id="main">Aguarde, estamos processando sua consulta.</div>',
    };
    for (const [nome, resultado] of Object.entries(casos)) await t.test(nome, async t => {
        const { consultar } = await portal(t, { resultado });
        await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_INVALID_RESPONSE');
    });
});

test('interrompe a consulta diante de CAPTCHA, login, falha HTTP e conteúdo incompatível', async t => {
    const casos = [
        [{ resultado: '<div class="g-recaptcha"></div>' }, 'CAPTCHA_REQUIRED'],
        [{ resultado: '<h1>Verificação de Segurança</h1>' }, 'CAPTCHA_REQUIRED'],
        [{ resultado: '<input type="password">' }, 'AUTH_REQUIRED'],
        [{ resultado: '<a>Entrar com GOV.BR</a>' }, 'AUTH_REQUIRED'],
        [{ status: 500 }, 'UNAVAILABLE'],
        [{ tipo: 'application/json' }, 'INVALID_RESPONSE'],
    ];
    for (const [opcoes, codigo] of casos) await t.test(codigo + JSON.stringify(opcoes), async t => {
        const { consultar } = await portal(t, opcoes);
        await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === `SIT_BA_${codigo}`);
    });
});

/** Barreiras carregadas por iframe ou script devem interromper antes de enviar placa e Renavam. */
test('não envia POST quando a entrada incorpora script ou iframe de CAPTCHA', async t => {
    const barreiras = {
        iframe: '<iframe src="/seguranca/captcha.html"></iframe>',
        recaptcha: '<script src="https://www.google.com/recaptcha/api.js"></script>',
        hcaptcha: '<script src="https://js.hcaptcha.com/1/api.js"></script>',
        turnstile: '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>',
        inline: '<script>grecaptcha.render("desafio", {});</script>',
    };
    for (const [nome, barreira] of Object.entries(barreiras)) await t.test(nome, async t => {
        const { consultar, visitas } = await portal(t, { formulario: formulario('anon1') + barreira });
        await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_CAPTCHA_REQUIRED');
        assert.deepEqual(visitas.map(v => v.metodo), ['GET']);
    });
});

/** Nem a resposta HTTP nem o formulário podem desviar dados para outra origem ou para emissão. */
test('recusa redirecionamento HTTP sem seguir o destino', async t => {
    const { consultar, visitas } = await portal(t, { redirect: '/emitir-boleto' });
    await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_AUTH_REQUIRED');
    assert.equal(visitas.length, 2);
});

test('recusa formulário alterado antes de enviar os dados', async t => {
    const casos = {
        origem: formulario('anon1').replace('/smt/consulta.action;jsessionid=anon1', 'http://example.invalid/smt/consulta.action'),
        emissao: formulario('anon1').replace('consulta.action', 'emitir.action'),
        semToken: formulario('anon1').replace('value="csrf-anon1"', 'value=""'),
        tokenInesperado: formulario('anon1').replace('value="token"', 'value="outra"'),
        duplicado: formulario('anon1') + formulario('anon1'),
    };
    for (const [nome, formulario] of Object.entries(casos)) await t.test(nome, async t => {
        const { consultar, visitas } = await portal(t, { formulario });
        await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_INVALID_RESPONSE');
        assert.equal(visitas.length, 1);
    });
});

test('recusa meta-refresh para outro destino ou sem declaração de processamento', async t => {
    for (const meta of ['0;url=http://example.invalid/smt/consulta.action', '0;url=/smt/emitir.action']) await t.test(meta, async t => {
        const { consultar, visitas } = await portal(t, { processando: processando.replace('content="0"', `content="${meta}"`) });
        await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_INVALID_RESPONSE');
        assert.equal(visitas.length, 2);
    });
    await t.test('sem declaração de processamento', async t => {
        const { consultar, visitas } = await portal(t, { processando: '<meta http-equiv="refresh" content="0">' });
        await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_INVALID_RESPONSE');
        assert.equal(visitas.length, 2);
    });
});

test('valida entradas antes de acessar a rede e sanitiza a descrição de erro', async t => {
    const { consultar, visitas } = await portal(t);
    for (const valores of [['TST', renavam], [placa, 123456789], [placa, '123456789'], [null, renavam]]) {
        await assert.rejects(() => consultar(...valores), erro => {
            assert.equal(coletor.descreverErroMultasSitBA(erro).status, 400);
            return coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_INVALID_INPUT';
        });
    }
    assert.equal(visitas.length, 0);
    assert.deepEqual(coletor.descreverErroMultasSitBA(new Error('cookie-secreto')), {
        status: 502, code: 'SIT_BA_UNAVAILABLE', message: 'Não foi possível consultar as multas na SIT-BA.',
    });
});

test('restringe a configuração ao endpoint oficial ou fixture local', async t => {
    const { consultar, visitas } = await portal(t);
    for (const base of ['http://example.invalid/smt/', 'http://127.0.0.1/smt/?token=segredo', 'http://usuario:senha@127.0.0.1/smt/', 'http://127.0.0.1/outro/', 'invalida']) {
        process.env.SIT_BA_URL = base;
        await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_INVALID_RESPONSE');
    }
    assert.equal(visitas.length, 0);
});

/** Um comentário gigante seria invisível ao parser, mas deve respeitar o limite de transferência. */
test('limita a resposta a 2 MiB mesmo quando o HTML visível seria válido', async t => {
    const { consultar } = await portal(t, { resultado: nadaConsta() + `<!--${'x'.repeat(2 * 1024 * 1024)}-->` });
    await assert.rejects(consultar, erro => coletor.descreverErroMultasSitBA(erro).code === 'SIT_BA_UNAVAILABLE');
});

/** Renovações do processamento não podem reiniciar o prazo total e prender a rota nacional. */
test('limita todo o processamento a 15 segundos sem reiniciar o prazo no refresh', { timeout: 20000 }, async t => {
    const espera = processando.replace('content="0"', 'content="1"');
    const { consultar, visitas } = await portal(t, { processando: espera, resultado: espera });
    const inicio = Date.now();
    await assert.rejects(consultar, erro => {
        const descritor = coletor.descreverErroMultasSitBA(erro);
        return descritor.code === 'SIT_BA_TIMEOUT' && descritor.status === 504;
    });
    assert.ok(Date.now() - inicio < 17500);
    assert.ok(visitas.length > 3);
    assert.equal(visitas.filter(v => v.metodo === 'POST').length, 1);
});
