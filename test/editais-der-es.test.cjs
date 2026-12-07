const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');

const intervalo = ['2026-01-01', '2026-12-07'];
const registro = (alteracoes = {}) => ({
    placa: 'TST1C34', nauto: 'RV00000001', data: '18/08/2025', codinfracao: '745-5/00',
    edital: '000016/2026', datapublicacao: '07/01/2026', tipoinformacao: 'Penalidade', valor: '130,16', ...alteracoes,
});
const resultado = infracoes => JSON.stringify({ status: { status: 'ok', message: '' }, infracoes });
const formulario = '<form id="formserver" method="post" action="./notificacoesTransito.aspx"><h3>NOTIFICAÇÕES DE AUTUAÇÃO E PENALIDADE NÃO RECEBIDAS (PUBLICADAS A PARTIR DE 11/05/2015)</h3><input id="txtplaca"><input type="button" value="Consultar" onclick="js_Consultar()"></form><script>function js_Consultar(){ var dataPost = "acao=consultaPlaca"; $.ajax({url:"ajax/ajaxConsultaInfracao.aspx",data:dataPost}); }</script>';

async function portal(t, corpo, opcoes = {}) {
    const app = express();
    const chamadas = [];
    app.use(express.urlencoded({ extended: false }));
    app.get('/notificacoesTransito.aspx', async (req, res) => {
        chamadas.push({ metodo: 'GET' });
        if (opcoes.redirectGet) return res.redirect(opcoes.redirectGet);
        if (opcoes.demoraGet) await new Promise(resolve => setTimeout(resolve, opcoes.demoraGet));
        res.cookie('sessao', 'fixture').type('html').send(opcoes.formulario ?? formulario);
    });
    app.post('/ajax/ajaxConsultaInfracao.aspx', (req, res) => {
        chamadas.push({ metodo: 'POST', corpo: { ...req.body }, cookie: req.headers.cookie });
        if (opcoes.redirect) return res.redirect(opcoes.redirect);
        if (opcoes.demora) return;
        res.status(opcoes.status || 200).type(opcoes.contentType || 'html').send(corpo);
    });
    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const anterior = process.env.DER_ES_EDITAIS_URL;
    process.env.DER_ES_EDITAIS_URL = `http://127.0.0.1:${servidor.address().port}/notificacoesTransito.aspx`;
    t.after(async () => {
        if (anterior === undefined) delete process.env.DER_ES_EDITAIS_URL;
        else process.env.DER_ES_EDITAIS_URL = anterior;
        servidor.closeAllConnections();
        await new Promise(resolve => servidor.close(resolve));
    });
    return { chamadas, consultar: (datas = intervalo) => require('../dist/utils/editaisDerES').editaisDerES.consultar('tst-1c34', ...datas) };
}

/** A data da publicação seleciona o edital; valor nominal histórico nunca vira saldo a pagar. */
test('consulta o acervo pelo fluxo público e preserva valor histórico sem inventar saldo', async t => {
    const { consultar, chamadas } = await portal(t, resultado([registro()]));
    assert.deepEqual(await consultar(), {
        fonte: 'DER-ES-EDITAIS', quantidade: 1, totalAPagarConhecido: null,
        ocorrencias: [{
            dataHoraMulta: '2025-08-18', dataVencimento: null, descricao: 'Enquadramento: 745-5/00',
            fonte: 'DER-ES-EDITAIS', identificador: 'RV00000001', linhaDigitavel: null, local: null,
            uf: 'ES', orgaoAutuador: '108200', valor: 130.16, valorAPagar: null,
        }],
    });
    assert.deepEqual(chamadas, [{ metodo: 'GET' }, { metodo: 'POST', corpo: { acao: 'consultaPlaca', txtplaca: 'TST1C34' }, cookie: 'sessao=fixture' }]);
});

/** Publicações sucessivas do mesmo auto não podem aumentar a quantidade de multas. */
test('deduplica autuação e penalidade depois de filtrar a data da publicação', async t => {
    const { consultar } = await portal(t, resultado([
        registro({ tipoinformacao: 'Autuação', valor: '', datapublicacao: '20/08/2025' }),
        registro(), registro({ tipoinformacao: 'Autuação', valor: '', datapublicacao: '08/01/2026' }),
        registro({ nauto: 'RV00000002', datapublicacao: '10/12/2026' }),
    ]));
    const consulta = await consultar();
    assert.equal(consulta.quantidade, 1);
    assert.equal(consulta.ocorrencias[0].valor, 130.16);
    assert.equal(consulta.ocorrencias[0].valorAPagar, null);
});

function erroEsperado(code, status = 502) {
    return erro => {
        const descricao = require('../dist/utils/editaisDerES').descreverErroEditaisDerES(erro);
        assert.equal(descricao.code, `DER_ES_EDITAIS_${code}`);
        assert.equal(descricao.status, status);
        assert.equal(typeof descricao.message, 'string');
        return true;
    };
}

test('recusa período anterior ao acervo sem apresentar ausência de multas', async t => {
    const { consultar, chamadas } = await portal(t, resultado([]));
    await assert.rejects(consultar(['2014-01-01', '2015-05-10']), erroEsperado('OUT_OF_COVERAGE'));
    assert.deepEqual(chamadas, [{ metodo: 'GET' }]);
});

test('interrompe antes do POST quando o formulário ganha CAPTCHA de imagem', async t => {
    const { consultar, chamadas } = await portal(t, resultado([]), { formulario: formulario.replace('</form>', '<img src="captcha.aspx"><input name="codigoSeguranca"></form>') });
    await assert.rejects(consultar(), erroEsperado('CAPTCHA_REQUIRED'));
    assert.deepEqual(chamadas, [{ metodo: 'GET' }]);
});

test('lista explicitamente vazia não informa saldo conhecido', async t => {
    const { consultar } = await portal(t, resultado([]));
    assert.deepEqual(await consultar(), { fonte: 'DER-ES-EDITAIS', ocorrencias: [], quantidade: 0, totalAPagarConhecido: null });
});

test('autuação e penalidade sem valor preservam desconhecido', async t => {
    const { consultar } = await portal(t, resultado([
        registro({ tipoinformacao: 'Autuação', valor: '' }), registro({ nauto: 'RV00000002', valor: '' }),
    ]));
    const consulta = await consultar();
    assert.equal(consulta.quantidade, 2);
    assert.ok(consulta.ocorrencias.every(item => item.valor === null && item.valorAPagar === null));
    assert.equal(consulta.totalAPagarConhecido, null);
});

test('respostas incompletas e registros inválidos não viram lista vazia nem resultado parcial', async t => {
    const casos = [
        ['JSON incompleto', '{'], ['sem lista', JSON.stringify({ status: { status: 'ok', message: '' } })],
        ['status de erro', JSON.stringify({ status: { status: 'error', message: 'Falha' }, infracoes: [] })],
        ['paginação inesperada', JSON.stringify({ status: { status: 'ok', message: '' }, infracoes: [], total: 4 })],
        ['mensagem junto ao sucesso', JSON.stringify({ status: { status: 'ok', message: 'Consulta parcial' }, infracoes: [] })],
        ['outra placa', resultado([registro(), registro({ placa: 'ZZZ9999' })])],
        ['registro sem auto', resultado([registro({ nauto: '' })])],
        ['data impossível', resultado([registro({ data: '31/02/2025' })])],
        ['publicação anterior à infração', resultado([registro({ datapublicacao: '01/01/2025' })])],
        ['publicação inválida fora do período', resultado([registro({ datapublicacao: '31/02/2020' })])],
        ['valor inválido fora do período', resultado([registro({ datapublicacao: '20/08/2025', valor: 'não informado' })])],
        ['enquadramento inválido', resultado([registro({ codinfracao: '7455' })])],
        ['tipo desconhecido', resultado([registro({ tipoinformacao: 'Pagamento' })])],
        ['sem edital', resultado([registro({ edital: '' })])],
        ['valor numérico sem contrato', resultado([registro({ valor: 130.16 })])],
        ['valor negativo', resultado([registro({ valor: '-130,16' })])],
        ['mesmo AIT com dados conflitantes', resultado([registro(), registro({ codinfracao: '746-3/00' })])],
        ['mesmo AIT com valores conflitantes', resultado([registro(), registro({ valor: '195,23' })])],
    ];
    for (const [nome, corpo] of casos) await t.test(nome, async t => {
        const { consultar } = await portal(t, corpo);
        await assert.rejects(consultar(), erroEsperado('INVALID_RESPONSE'));
    });
});

test('interrompe em erro HTTP, login, CAPTCHA, mudança de formulário e redirecionamento', async t => {
    const casos = [
        ['erro HTTP', { status: 503 }, resultado([]), 'UNAVAILABLE'],
        ['login HTTP', { status: 401 }, resultado([]), 'AUTH_REQUIRED'],
        ['redirect POST', { redirect: '/destino-nao-consultado' }, resultado([]), 'AUTH_REQUIRED'],
        ['redirect GET', { redirectGet: '/destino-nao-consultado' }, resultado([]), 'AUTH_REQUIRED'],
        ['login no formulário', { formulario: formulario + '<input type="password">' }, resultado([]), 'AUTH_REQUIRED'],
        ['login no POST', {}, '<form><input type="password"></form>', 'AUTH_REQUIRED'],
        ['captcha no POST', {}, '<div class="g-recaptcha"></div>', 'CAPTCHA_REQUIRED'],
        ['ação alterada', { formulario: formulario.replace('acao=consultaPlaca', 'acao=outraConsulta') }, resultado([]), 'INVALID_RESPONSE'],
        ['URL inválida no formulário', { formulario: formulario.replace('./notificacoesTransito.aspx', 'http://[') }, resultado([]), 'INVALID_RESPONSE'],
        ['cobertura omitida', { formulario: formulario.replace('11/05/2015', 'data desconhecida') }, resultado([]), 'INVALID_RESPONSE'],
        ['HTML de erro HTTP 200', {}, '<h1>Serviço indisponível</h1>', 'INVALID_RESPONSE'],
        ['content-type desconhecido', { contentType: 'text/plain' }, resultado([]), 'INVALID_RESPONSE'],
    ];
    for (const [nome, opcoes, corpo, code] of casos) await t.test(nome, async t => {
        const { consultar, chamadas } = await portal(t, corpo, opcoes);
        await assert.rejects(consultar(), erroEsperado(code));
        assert.ok(chamadas.length <= 2);
        if (opcoes.formulario || opcoes.redirectGet) assert.equal(chamadas.length, 1);
    });
});

test('rejeita origem externa e entrada inválida antes de consultar', async t => {
    const { consultar, chamadas } = await portal(t, resultado([]));
    process.env.DER_ES_EDITAIS_URL = 'https://exemplo.invalid/notificacoesTransito.aspx';
    await assert.rejects(consultar(), erroEsperado('INVALID_RESPONSE'));
    await assert.rejects(consultar(['2026-02-31', '2026-12-07']), erroEsperado('INVALID_INPUT', 400));
    await assert.rejects(consultar(['2026-12-07', '2026-01-01']), erroEsperado('INVALID_INPUT', 400));
    await assert.rejects(require('../dist/utils/editaisDerES').editaisDerES.consultar('invalida', ...intervalo), erroEsperado('INVALID_INPUT', 400));
    assert.deepEqual(chamadas, []);
});

test('limita tamanho da resposta a 2 MiB', async t => {
    const { consultar } = await portal(t, ' '.repeat(2 * 1024 * 1024 + 1));
    await assert.rejects(consultar(), erroEsperado('UNAVAILABLE'));
});

test('prazo total de 15 segundos inclui GET e POST', { timeout: 22000 }, async t => {
    const { consultar, chamadas } = await portal(t, '', { demoraGet: 3000, demora: true });
    const inicio = performance.now();
    await assert.rejects(consultar(), erroEsperado('TIMEOUT', 504));
    assert.ok(performance.now() - inicio < 17500, 'O prazo não deve recomeçar ao enviar o POST.');
    assert.equal(chamadas.length, 2);
});
