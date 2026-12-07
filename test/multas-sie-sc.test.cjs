const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const { load } = require('cheerio');
let coletor;
try { coletor = require('../dist/utils/multasSieSC'); } catch (erro) {
    if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

const placa = 'TST1C34';
const renavam = '00123456789';
const positivo = fs.readFileSync(path.join(__dirname, 'fixtures/multas-sie-sc-positivo.html'), 'utf8');
const formulario = '<form name="gemautoForm" id="main" method="post" action="/gem/consultaAutos.do;jsessionid=SESSAO_PUBLICA?method=consulta"><input name="entity.cdPlaca"><input name="nuRenavam"><input name="nuAuto"><input name="image" type="image"></form>';

async function portal(t, opcoes = {}) {
    const app = express();
    const visitas = [];
    let sessao = 0;
    app.use(express.urlencoded({ extended: false }));
    app.use((req, res) => {
        visitas.push({ metodo: req.method, caminho: req.path, parametros: req.query, corpo: req.body, headers: req.headers });
        if (opcoes.responder) return opcoes.responder(req, res);
        if (req.method === 'GET') {
            const identificador = `S${++sessao}`;
            res.setHeader('Set-Cookie', `JSESSIONID=${identificador}; Path=/gem; HttpOnly`);
            return res.type('html').send(opcoes.formulario ?? formulario.replace('SESSAO_PUBLICA', identificador));
        }
        if (opcoes.pendente) return;
        if (opcoes.redirect) return res.redirect(opcoes.redirect);
        res.status(opcoes.status || 200).type(opcoes.tipo || 'html').send(opcoes.resultado ?? positivo);
    });
    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const anterior = process.env.SIE_SC_URL;
    process.env.SIE_SC_URL = `http://127.0.0.1:${servidor.address().port}/gem/consultaAutos.do?method=consulta`;
    t.after(async () => {
        if (anterior === undefined) delete process.env.SIE_SC_URL;
        else process.env.SIE_SC_URL = anterior;
        servidor.closeAllConnections();
        await new Promise(resolve => servidor.close(resolve));
    });
    return { visitas, consultar: (p = placa, r = renavam) => {
        assert.equal(typeof coletor?.multasSieSC?.consultar, 'function', 'O adaptador SIE-SC deve estar disponível.');
        return coletor.multasSieSC.consultar(p, r);
    } };
}

/** O auto público não comprova valor a pagar; a identidade precisa vir do resultado e dados pessoais ficam fora. */
test('consulta SIE por sessão pública e devolve somente o auto identificado sem saldo presumido', async t => {
    const { consultar, visitas } = await portal(t);
    assert.deepEqual(await consultar('tst-1c34'), {
        fonte: 'SIE-SC', quantidade: 1, totalAPagarConhecido: null,
        ocorrencias: [{
            dataHoraMulta: '2026-04-21 12:00', dataVencimento: null,
            descricao: 'Conduzir veíc c/ defeito no sist de iluminação, sinaliz ou lâmpadas queimadas (ART 230, XXII CTB)',
            fonte: 'SIE-SC', identificador: 'C000000001', linhaDigitavel: null,
            local: 'SC418/ KM: 19,25 / FINAL DA PAV EM CONCRETO CIMENT', uf: 'SC',
            orgaoAutuador: null, valor: null, valorAPagar: null,
        }],
    });
    assert.equal(visitas.length, 2);
    assert.deepEqual(visitas.map(item => item.metodo), ['GET', 'POST']);
    assert.equal(visitas[0].headers.cookie, undefined);
    assert.equal(visitas[1].headers.cookie, 'JSESSIONID=S1');
    assert.deepEqual({ ...visitas[1].corpo }, { 'entity.cdPlaca': placa, nuRenavam: renavam, nuAuto: '' });
    assert.equal(visitas[1].headers.authorization, undefined);
    assert.equal(visitas[1].caminho, '/gem/consultaAutos.do;jsessionid=S1');
});

function alterar(mudar) {
    const $ = load(positivo);
    mudar($);
    return $.html();
}

function codigoEsperado(codigo) {
    return erro => coletor.descreverErroMultasSieSC(erro).code === `SIE_SC_${codigo}`;
}

/** Campo refletido não valida identidade e uma página parcial não pode virar resposta vazia. */
test('rejeita placa diferente, vazio sem identidade e estruturas de resultado incompletas', async t => {
    const casos = {
        outraPlaca: alterar($ => $('.placa').text('ABC1D23')),
        somenteFormulario: formulario + '<script>alert("Não foram encontrados registros para os parâmetros informados.");</script>',
        inputRefletido: formulario.replace('name="entity.cdPlaca"', `name="entity.cdPlaca" value="${placa}"`),
        semPlaca: alterar($ => $('.placa').remove()),
        duasPlacas: alterar($ => $('.placa').after('<span class="placa">TST1C34</span>')),
        semAutos: alterar($ => $('table.multas,span.Titulo').filter((_, el) => !$(el).text().includes('Informações do veículo')).remove()),
        semSecao: alterar($ => $('[id="aazone.autoList"]').removeAttr('id')),
        semTituloResultado: alterar($ => $('#Titulo').remove()),
        tituloDesconhecido: alterar($ => $('span.Titulo').last().text('Registro administrativo desconhecido')),
        tabelaSemTitulo: alterar($ => $('table.multas').last().after($('table.multas').last().clone())),
        localAusente: alterar($ => $('table.Interna tr').filter((_, el) => $(el).children().first().text().trim() === 'Local').remove()),
        dataInvalida: positivo.replace('21/04/2026', '31/02/2026'),
        horaInvalida: positivo.replace('12:00', '25:00'),
        campoRepetido: alterar($ => $('table.Interna tbody').append($('table.Interna tr').first().clone())),
    };
    for (const [nome, resultado] of Object.entries(casos)) await t.test(nome, async t => {
        const { consultar } = await portal(t, { resultado });
        await assert.rejects(consultar, codigoEsperado('INVALID_RESPONSE'));
    });
});

test('preserva acentos ISO-8859-1 do portal oficial e não expõe infrator ou links auxiliares', async t => {
    const { consultar } = await portal(t, {
        responder(req, res) {
            res.setHeader('Content-Type', 'text/html;charset=ISO-8859-1');
            res.send(Buffer.from(req.method === 'GET' ? formulario : positivo, 'latin1'));
        },
    });
    const resultado = await consultar();
    assert.match(resultado.ocorrencias[0].descricao, /iluminação.*lâmpadas/);
    assert.equal(/INFRATOR|popupPlanta|detrannet/i.test(JSON.stringify(resultado)), false);
});

test('deduplica auto idêntico e recusa versões conflitantes', async t => {
    for (const conflitante of [false, true]) await t.test(String(conflitante), async t => {
        const resultado = alterar($ => {
            const titulo = $('span.Titulo').last().clone();
            const tabela = $('table.multas').last().clone();
            if (conflitante) tabela.find('table.Interna tr').eq(1).children('td').last().text('Outro local');
            $('table.multas').last().after(titulo, tabela);
        });
        const { consultar } = await portal(t, { resultado });
        if (conflitante) await assert.rejects(consultar, codigoEsperado('INVALID_RESPONSE'));
        else assert.equal((await consultar()).quantidade, 1);
    });
});

/** Links auxiliares do mesmo quadro não podem contradizer o número de auto exibido. */
test('recusa AIT no título contradito pelos identificadores auxiliares sem abrir os links', async t => {
    const resultado = alterar($ => $('span.Titulo').last().text('Auto de Infração N. C000000002'));
    const { consultar, visitas } = await portal(t, { resultado });
    await assert.rejects(consultar, codigoEsperado('INVALID_RESPONSE'));
    assert.equal(visitas.length, 2);
});

test('aceita auto completo quando o portal não oferece links auxiliares opcionais', async t => {
    const { consultar, visitas } = await portal(t, { resultado: alterar($ => $('table.multas a').remove()) });
    assert.equal((await consultar()).ocorrencias[0].identificador, 'C000000001');
    assert.equal(visitas.length, 2);
});

test('interrompe CAPTCHA, login, redirecionamento e falhas externas antes de extrair autos', async t => {
    const casos = [
        [{ resultado: '<div class="g-recaptcha"></div>' + positivo, status: 403 }, 'CAPTCHA_REQUIRED'],
        [{ formulario: '<script src="https://js.hcaptcha.com/1/api.js"></script>' }, 'CAPTCHA_REQUIRED'],
        [{ resultado: '<script>grecaptcha.execute();</script>' + positivo }, 'CAPTCHA_REQUIRED'],
        [{ resultado: '<h1>Verificação de Segurança</h1>' }, 'CAPTCHA_REQUIRED'],
        [{ resultado: '<input type="password">' }, 'AUTH_REQUIRED'],
        [{ status: 401 }, 'AUTH_REQUIRED'],
        [{ redirect: 'https://example.invalid/receber' }, 'AUTH_REQUIRED'],
        [{ status: 503 }, 'UNAVAILABLE'],
        [{ resultado: '<h1>Portal em manutenção</h1>' }, 'INVALID_RESPONSE'],
        [{ resultado: '{"autos":[]}', tipo: 'json' }, 'INVALID_RESPONSE'],
    ];
    for (const [opcoes, codigo] of casos) await t.test(codigo + JSON.stringify(opcoes).slice(0, 90), async t => {
        const { consultar, visitas } = await portal(t, opcoes);
        await assert.rejects(consultar, codigoEsperado(codigo));
        assert.ok(visitas.length <= 2);
        assert.ok(visitas.filter(item => item.metodo === 'POST').length <= 1);
    });
});

test('recusa formulário e configuração que mudam origem, caminho ou operação', async t => {
    for (const action of ['https://example.invalid/gem/consultaAutos.do?method=consulta', '/gem/consultaAutos.do?method=emitir', '/gem/emitir.do?method=consulta', '/gem/consultaAutos.do?method=consulta&renavam=x']) await t.test(action, async t => {
        const { consultar, visitas } = await portal(t, { formulario: formulario.replace('/gem/consultaAutos.do;jsessionid=SESSAO_PUBLICA?method=consulta', action) });
        await assert.rejects(consultar, codigoEsperado('INVALID_RESPONSE'));
        assert.equal(visitas.length, 1);
    });
    const { consultar, visitas } = await portal(t);
    for (const url of ['https://example.invalid/gem/consultaAutos.do?method=consulta', 'http://www.sie.sc.gov.br/gem/consultaAutos.do?method=consulta', 'http://user:senha@127.0.0.1/gem/consultaAutos.do?method=consulta', 'http://127.0.0.1/gem/consultaAutos.do?method=pagar', 'invalida']) {
        process.env.SIE_SC_URL = url;
        await assert.rejects(consultar, codigoEsperado('INVALID_RESPONSE'));
    }
    assert.equal(visitas.length, 0);
});

test('valida entrada antes da rede e mantém erros sem dados veiculares ou detalhes da origem', async t => {
    const { consultar, visitas } = await portal(t);
    for (const entradas of [['TST', renavam], [placa, 123456789], [placa, '123456789'], [null, renavam]]) await assert.rejects(() => consultar(...entradas), codigoEsperado('INVALID_INPUT'));
    assert.equal(visitas.length, 0);
    const descricao = coletor.descreverErroMultasSieSC(new Error('Renavam privado, cookie secreto, URL interna'));
    assert.equal(descricao.status, 502);
    assert.equal(descricao.code, 'SIE_SC_UNAVAILABLE');
    assert.equal(/privado|secreto|interna/.test(descricao.message), false);
});

/** Duas consultas em voo não podem trocar as sessões nem as placas retornadas. */
test('isola cookies de consultas concorrentes', async t => {
    let sequencia = 0;
    const { consultar, visitas } = await portal(t, {
        responder(req, res) {
            if (req.method === 'GET') {
                const sessao = `PAR${++sequencia}`;
                res.setHeader('Set-Cookie', `JSESSIONID=${sessao}; Path=/gem; HttpOnly`);
                return res.type('html').send(formulario.replace('SESSAO_PUBLICA', sessao));
            }
            const sessao = /;jsessionid=(\w+)/.exec(req.path)?.[1];
            assert.equal(req.headers.cookie, `JSESSIONID=${sessao}`);
            res.type('html').send(positivo.replaceAll(placa, req.body['entity.cdPlaca']));
        },
    });
    const resultados = await Promise.all([consultar(), consultar('TST2D45', '00987654321')]);
    assert.deepEqual(resultados.map(item => item.quantidade), [1, 1]);
    const recebidos = visitas.filter(item => item.metodo === 'POST').map(item => item.headers.cookie);
    assert.equal(new Set(recebidos).size, 2);
    assert.equal(visitas.length, 4);
});

test('limita cada página a 2 MiB antes de interpretar o resultado', async t => {
    for (const etapa of ['formulario', 'resultado']) await t.test(etapa, async t => {
        const { consultar } = await portal(t, { [etapa]: 'x'.repeat(2 * 1024 * 1024 + 1) });
        await assert.rejects(consultar, codigoEsperado('UNAVAILABLE'));
    });
});

test('aplica prazo total de 20 segundos às duas etapas sem repetir POST', { timeout: 24000 }, async t => {
    const { consultar, visitas } = await portal(t, {
        responder(req, res) {
            if (req.method === 'GET') setTimeout(() => res.type('html').send(formulario), 4000);
        },
    });
    const inicio = Date.now();
    await assert.rejects(consultar, erro => {
        const descricao = coletor.descreverErroMultasSieSC(erro);
        return descricao.status === 504 && descricao.code === 'SIE_SC_TIMEOUT';
    });
    assert.ok(Date.now() - inicio < 22000);
    assert.equal(visitas.length, 2);
});
