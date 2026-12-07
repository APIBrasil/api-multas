const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const axios = require('axios');
const { editaisSantos, descreverErroEditaisSantos } = require('../dist/utils/editaisSantos');

const intervalo = ['2021-01-01', '2021-12-31'];
const cabecalhos = ['Placa', 'AIT', 'Data da Infração', 'Enquadramento', 'Data de publicação', 'Tipo de Notificação', 'Edital'];
const linha = (ait = '5U100001', publicacao = '12/03/2021', tipo = 'Autuação') =>
    ['TST1C34', ait, '01/03/2021', '74550', publicacao, tipo, '<a href="/infracoes_arquivos/pdf/20210308A.pdf">PDF</a>'];
function resultado(linhas, complemento = '') {
    return `<h2>RESULTADO DA PESQUISA</h2><table><tr>${cabecalhos.map(c => `<td>${c}</td>`).join('')}</tr>${linhas.map(l => `<tr>${l.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>${complemento}`;
}
function formulario() {
    return '<p>Infrações e penalidades publicadas no diário oficial do município</p><p>Abaixo, com a placa do veículo, você consulta publicações de 01/01/2020 a 14/08/2023.</p><form action="./index.php" method="post"><input name="p" value="pesqMultasExibir"><input name="nTextoPesq" maxlength="7"><input type="submit" name="submit" value="Pesquisar &gt;&gt;"></form>';
}
async function portal(t, html, opcoes = {}) {
    const app = express();
    const consultas = [];
    app.use(express.urlencoded({ extended: false }));
    app.get('/infracoes/index.php', (req, res) => res.send(opcoes.formulario ?? formulario()));
    app.post('/infracoes/index.php', (req, res) => {
        consultas.push({ ...req.body });
        if (opcoes.redirect) return res.redirect(opcoes.redirect);
        res.status(opcoes.status || 200).type(opcoes.contentType || 'html').send(html);
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const anterior = process.env.SANTOS_EDITAIS_URL;
    process.env.SANTOS_EDITAIS_URL = `http://127.0.0.1:${server.address().port}/infracoes/index.php`;
    t.after(() => {
        if (anterior === undefined) delete process.env.SANTOS_EDITAIS_URL;
        else process.env.SANTOS_EDITAIS_URL = anterior;
        server.closeAllConnections();
        return new Promise(resolve => server.close(resolve));
    });
    return { consultas, consultar: (datas = intervalo) => editaisSantos.consultar('tst-1c34', ...datas) };
}

/** Uma notificação de autuação e outra de penalidade do mesmo AIT não são duas multas. */
test('consulta a placa no formulário público e deduplica autuação e penalidade sem inventar saldo', async t => {
    const { consultar, consultas } = await portal(t, resultado([linha(), linha('5U100001', '09/04/2021', 'Penalidade'), linha('5U100002')]));
    assert.deepEqual(await consultar(), [
        { dataHoraMulta: '2021-03-01', dataVencimento: null, descricao: 'Enquadramento: 74550', fonte: 'CET-SANTOS', identificador: '5U100001', linhaDigitavel: null, local: null, uf: null, valor: null },
        { dataHoraMulta: '2021-03-01', dataVencimento: null, descricao: 'Enquadramento: 74550', fonte: 'CET-SANTOS', identificador: '5U100002', linhaDigitavel: null, local: null, uf: null, valor: null },
    ]);
    assert.deepEqual(consultas, [{ p: 'pesqMultasExibir', nTextoPesq: 'TST1C34', submit: 'Pesquisar >>' }]);
});

test('filtra pela publicação antes de deduplicar o AIT', async t => {
    const anterior = linha('5U100001', '31/12/2020').map((c, i) => i === 2 ? '01/12/2020' : c);
    const { consultar } = await portal(t, resultado([anterior, linha('5U100001', '09/04/2021', 'Penalidade'), linha('5U100002', '15/02/2022')]));
    const autos = await consultar();
    assert.equal(autos.length, 1);
    assert.equal(autos[0].identificador, '5U100001');
});

test('não interpreta enquadramento formatado como âncora sem destino como paginação', async t => {
    const registro = linha().map((c, i) => i === 3 ? '<a class="txtListagem">74550</a>' : c);
    const { consultar } = await portal(t, resultado([registro]));
    assert.equal((await consultar())[0].descricao, 'Enquadramento: 74550');
});

test('não confunde o script reCAPTCHA compartilhado com um desafio no formulário de editais', async t => {
    const compartilhado = '<form><input type="hidden" name="g-recaptcha-response"></form><script src="https://www.google.com/recaptcha/api.js?render=chave-publica"></script>';
    const { consultar } = await portal(t, resultado([linha()]), { formulario: formulario() + compartilhado });
    assert.equal((await consultar()).length, 1);
});

test('não consulta períodos fora da cobertura explicitamente declarada pelo acervo', async t => {
    const { consultar, consultas } = await portal(t, resultado([linha()]));
    assert.deepEqual(await consultar(['2024-01-01', '2024-12-31']), []);
    assert.equal(consultas.length, 0);
});

test('reconhece somente a ausência explícita exibida pelo acervo público', async t => {
    const { consultar } = await portal(t, '<h1 align="center"> Placa N&atilde;o Encontrada </h1>');
    assert.deepEqual(await consultar(), []);
});

for (const [nome, html, opcoes, codigo] of [
    ['HTTP indisponível', 'Indisponível', { status: 503 }, 'SANTOS_EDITAIS_UNAVAILABLE'],
    ['redirecionamento', '', { redirect: 'https://example.invalid/' }, 'SANTOS_EDITAIS_UNAVAILABLE'],
    ['conteúdo não HTML', resultado([linha()]), { contentType: 'application/json' }, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['HTML sem resultado', '<h1>Serviço em manutenção</h1>', {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['tabela vazia sem ausência explícita', resultado([]), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['ausência contraditória com registros', resultado([linha()], '<h1>Placa Não Encontrada</h1>'), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['desafio humano', '<div class="g-recaptcha">Confirme que é humano</div>', {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['login', '<input type="password">', {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['formulário diferente', resultado([linha()]), { formulario: formulario().replace('nTextoPesq', 'outroCampo') }, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['cobertura desconhecida', resultado([linha()]), { formulario: formulario().replace('01/01/2020 a 14/08/2023', 'período indisponível') }, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['paginação nova não percorrida', resultado([linha()], '<a href="?pagina=2">Próxima</a>'), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['placa diferente no mesmo registro', resultado([['OUT1234', ...linha().slice(1)]]), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['data impossível', resultado([linha().map((c, i) => i === 2 ? '31/02/2021' : c)]), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['publicação fora do acervo', resultado([linha('5U100001', '01/01/2025')]), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['registro incompleto', resultado([linha().slice(0, -1)]), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['link de edital externo', resultado([linha().map((c, i) => i === 6 ? '<a href="https://example.invalid/edital.pdf">PDF</a>' : c)]), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['AIT duplicado com datas divergentes', resultado([linha(), linha().map((c, i) => i === 2 ? '02/03/2021' : c)]), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
    ['resposta além do orçamento', resultado(Array.from({ length: 2001 }, () => linha())), {}, 'SANTOS_EDITAIS_INVALID_RESPONSE'],
]) {
    test(`não apresenta lista vazia em caso de ${nome}`, async t => {
        const { consultar } = await portal(t, html, opcoes);
        await assert.rejects(consultar, erro => descreverErroEditaisSantos(erro).code === codigo);
    });
}

test('não envia placa ou período inválidos à fonte', async t => {
    const { consultas } = await portal(t, resultado([linha()]));
    for (const entrada of [['TST1C340', ...intervalo], ['TST1C34', '2021-02-30', '2021-12-31'], ['TST1C34', '2022-01-01', '2021-12-31']]) {
        await assert.rejects(() => editaisSantos.consultar(...entrada), erro => descreverErroEditaisSantos(erro).code === 'SANTOS_EDITAIS_INVALID_RESPONSE');
    }
    assert.equal(consultas.length, 0);
});

test('prazo de rede excedido permanece falha e nunca ausência de multas', async t => {
    t.mock.method(axios, 'request', async () => { throw new axios.AxiosError('tempo esgotado', 'ECONNABORTED'); });
    await assert.rejects(() => editaisSantos.consultar('TST1C34', ...intervalo), erro => descreverErroEditaisSantos(erro).code === 'SANTOS_EDITAIS_TIMEOUT');
});
