const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const puppeteer = require('puppeteer');
const { Camoufox } = require('camoufox');
const { lerExtratoSefMG } = require('../dist/utils/extratoSefMG');

const placa = 'TST1C34';
const renavam = '00123456789';
let navegador;
let navegadorFirefox;

before(async () => { navegador = await puppeteer.launch({ headless: 'new' }); });
after(async () => { if (navegador) await navegador.close(); });
before(async () => {
    const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux';
    navegadorFirefox = await Camoufox({ headless: true, os, humanize: false });
});
after(async () => { if (navegadorFirefox) await navegadorFirefox.close(); });

function parcela(descricao, situacao = 'Pago', rotulo = 'Valor', valor = 'R$ 879,45', vencimento = '01/02/2026') {
    let pagamento = situacao === 'Pago' ? '<tr><td>Pago em:</td><td>01/02/2026</td></tr>' : '';
    if (situacao === 'Atrasado') pagamento = '<tr><td>Vencimento:</td><td>' + vencimento + '</td></tr>';
    return '<div><div><h5><span>' + descricao + '</span></h5></div><p>&nbsp;' + situacao +
        '</p><table><tbody>' + pagamento + '<tr><td>' + rotulo + ':</td><td>' + valor + '</td></tr></tbody></table></div>';
}

function exercicio(ano, linhas) {
    return '<div data-testid="detalhamento-accordion-' + ano + '"><div role="button" tabindex="0" aria-expanded="false" data-testid="detalhamento-accordion-summary-' + ano +
        '" onclick="this.setAttribute(\'aria-expanded\',\'true\'); this.nextElementSibling.hidden=false">Exercício: <span data-testid="detalhamento-accordion-period">' +
        ano + '</span><button onclick="window.clicouComprovante = true">Comprovante</button></div>' +
        '<div hidden role="region">' + linhas.join('') + '</div></div>';
}

async function abrir(t, anos, { placaExibida = placa, renavamExibido = '123456789', data = '04/12/2026 às 03:31:51', tabela = '' } = {}, browser = navegador) {
    const pagina = await browser.newPage();
    t.after(() => pagina.close());
    await pagina.setContent('<main><strong>Consulta realizada  em ' + data + ' !</strong><section id="info-proprietario-veiculo">' +
        '<div data-testid="info-renavam"><span>Renavam :</span> ' + renavamExibido + '</div><div data-testid="info-placa"><span>Placa :</span> ' +
        placaExibida + '</div></section>' + tabela + '<section id="detalhamento-valores"><h2>Detalhamento dos valores</h2>' +
        anos.join('') + '</section></main>');
    return pagina;
}

test('cota única, três parcelas e licenciamento pagos geram saldo zero no período integral lido', async t => {
    const pagina = await abrir(t, [
        exercicio(2025, [parcela('Cota única IPVA (-3%)'), parcela('Licenciamento')]),
        exercicio(2026, [parcela('Parcela IPVA 1'), parcela('Parcela IPVA 2'), parcela('Parcela IPVA 3'), parcela('Licenciamento')]),
    ]);
    const resultado = await lerExtratoSefMG(pagina, placa, renavam);
    assert.deepEqual(resultado.exercicios.slice().sort(), [2025, 2026]);
    assert.equal(resultado.consultadoEm, '2026-12-04T06:31:51.000Z');
    assert.deepEqual(resultado.debitosIPVA, { ocorrencia: null, totalDebito: 0 });
    assert.deepEqual(resultado.debitosLicenciamento, { ocorrencia: null, totalDebito: 0 });
    assert.equal(await pagina.evaluate(() => Boolean(window.clicouComprovante)), false);
});

function tabelaDePagamento(linhas, titulo = 'Total disponível para pagamento') {
    const colunas = ['Exercícios', 'Cota única', 'IPVA 1', 'IPVA 2', 'IPVA 3', 'Taxa lic. única', 'Total'];
    return '<section><h2>' + titulo + '</h2><table><thead><tr>' + colunas.map(c => '<th>' + c + '</th>').join('') +
        '</tr></thead><tbody>' + linhas.map(linha => '<tr>' + linha.map(c => '<td>' +
            (String(c).startsWith('R$') ? '<input type="checkbox">' : '') + c + '</td>').join('') + '</tr>').join('') + '</tbody></table></section>';
}

test('valor atrasado exige coincidência entre cartão e coluna do mesmo exercício', async t => {
    const parcelas = [parcela('Parcela IPVA 1'), parcela('Parcela IPVA 2', 'Atrasado', 'Valor', 'R$ 111,17'),
        parcela('Parcela IPVA 3', 'Atrasado', 'Valor', 'R$ 87,91'), parcela('Licenciamento', 'Atrasado', 'Valor', 'R$ 31,20')];
    const linha = [2026, '-', '-', 'R$ 111,17', 'R$ 87,91', 'R$ 31,20', 'R$ 230,28'];
    const pagina = await abrir(t, [exercicio(2026, parcelas)], { tabela: tabelaDePagamento([linha]) });
    const resultado = await lerExtratoSefMG(pagina, placa, renavam);
    assert.deepEqual(resultado.debitosIPVA, { ocorrencia: [
        { exercicio: 2026, descricao: 'Parcela IPVA 2', valor: 111.17 }, { exercicio: 2026, descricao: 'Parcela IPVA 3', valor: 87.91 },
    ], totalDebito: 199.08 });
    assert.deepEqual(resultado.debitosLicenciamento, { ocorrencia: [{ exercicio: 2026, descricao: 'Licenciamento', valor: 31.20 }], totalDebito: 31.20 });
});

test('valor original, incorreto, sem vencimento válido, em outra tabela ou em coluna trocada mantém o tributo desconhecido', async t => {
    const linha = [2026, '-', '-', 'R$ 111,17', 'R$ 87,91', '-', 'R$ 199,08'];
    const outraColuna = [2026, '-', '-', 'R$ 87,91', 'R$ 111,17', '-', 'R$ 199,08'];
    const tabela = tabelaDePagamento([linha]);
    for (const [rotulo, valor, vencimento, tabelaApresentada] of [
        ['Valor original', 'R$ 111,17', '01/02/2026', tabela],
        ['Valor', 'R$ 11,17', '01/02/2026', tabela],
        ['Valor', 'R$ 111,17', '31/02/2026', tabela],
        ['Valor', 'R$ 111,17', '01/02/2026', tabelaDePagamento([outraColuna])],
        ['Valor', 'R$ 111,17', '01/02/2026', tabelaDePagamento([linha], 'Histórico')],
        ['Valor', 'R$ 111,17', '01/02/2026', ''],
    ]) {
        const pagina = await abrir(t, [exercicio(2026, [parcela('Parcela IPVA 1'), parcela('Parcela IPVA 2', 'Atrasado', rotulo, valor, vencimento),
            parcela('Parcela IPVA 3', 'Atrasado', 'Valor', 'R$ 87,91'), parcela('Licenciamento')])], { tabela: tabelaApresentada });
        const resultado = await lerExtratoSefMG(pagina, placa, renavam);
        assert.deepEqual(resultado.debitosIPVA, { ocorrencia: null, totalDebito: null });
        assert.equal(resultado.debitosLicenciamento.totalDebito, 0);
    }
});

test('IPVA autuado sem importe preserva o licenciamento em aberto do mesmo exercício', async t => {
    const linha = [2024, '-', 'autuado', '-', '-', 'R$ 33,20', 'R$ 33,20'];
    const itens = [parcela('IPVA', 'Autuado', 'Valor', ''), parcela('Licenciamento', 'Atrasado', 'Valor', 'R$ 33,20', '05/04/2024'),
        '<aside><h5>2024 - IPVA AUTUADO</h5><div><p>O pagamento do IPVA autuado em processo tributário administrativo</p></div></aside>'];
    const pagina = await abrir(t, [exercicio(2024, itens)], { tabela: tabelaDePagamento([linha]) });
    const resultado = await lerExtratoSefMG(pagina, placa, renavam);
    assert.equal(resultado.debitosIPVA.totalDebito, null);
    assert.equal(resultado.debitosLicenciamento.totalDebito, 33.20);
});

test('mantém as parcelas confirmadas de outro exercício quando há IPVA autuado, em ambas as ordens', async t => {
    const incompleto = exercicio(2024, [parcela('IPVA', 'Autuado', 'Valor', ''), parcela('Licenciamento')]);
    const confirmado = exercicio(2025, [parcela('Parcela IPVA 1'), parcela('Parcela IPVA 2'),
        parcela('Parcela IPVA 3', 'Atrasado', 'Valor', 'R$ 87,91', '01/05/2025'), parcela('Licenciamento')]);
    const tabela = tabelaDePagamento([[2024, '-', 'autuado', '-', '-', '-', '-'], [2025, '-', '-', '-', 'R$ 87,91', '-', 'R$ 87,91']]);
    for (const anos of [[incompleto, confirmado], [confirmado, incompleto]]) {
        const pagina = await abrir(t, anos, { tabela });
        const resultado = await lerExtratoSefMG(pagina, placa, renavam);
        assert.deepEqual(resultado.debitosIPVA, { ocorrencia: [{ exercicio: 2025, descricao: 'Parcela IPVA 3', valor: 87.91 }], totalDebito: null });
        assert.equal(resultado.debitosLicenciamento.totalDebito, 0);
    }
});

test('cobrança sob uma alternativa de IPVA que o cartão não explica torna o exercício inconclusivo', async t => {
    const tabela = tabelaDePagamento([[2026, '-', 'autuado', '-', '-', '-', '-']]);
    const pagina = await abrir(t, [exercicio(2026, [parcela('Cota única IPVA'), parcela('Licenciamento')])], { tabela });
    const resultado = await lerExtratoSefMG(pagina, placa, renavam);
    assert.equal(resultado.debitosIPVA.totalDebito, null);
    assert.equal(resultado.debitosLicenciamento.totalDebito, 0);
});

test('valida placa e Renavam exclusivamente nas linhas de identificação', async t => {
    for (const id of [{ placaExibida: 'TST9999' }, { renavamExibido: '999999999' }]) {
        const pagina = await abrir(t, [exercicio(2025, [parcela('Licenciamento')])], id);
        await pagina.evaluate((p, r) => { document.body.append('Placa: ' + p + ' Renavam: ' + r); }, placa, renavam);
        await assert.rejects(lerExtratoSefMG(pagina, placa, renavam), { code: 'MG_SEF_EXTRATO_INVALIDO' });
    }
});

test('dados de IPVA incompletos, ambíguos ou duplicados preservam apenas o licenciamento confirmado', async t => {
    const parcial = parcela('Parcela IPVA 1');
    const unica = parcela('Cota única IPVA (-3%)');
    for (const linhas of [[parcial], [unica, parcial], [unica, unica], [parcela('Cota única IPVA', 'Em aberto')]]) {
        const pagina = await abrir(t, [exercicio(2025, [unica, parcela('Licenciamento')]), exercicio(2026, [...linhas, parcela('Licenciamento')])]);
        const resultado = await lerExtratoSefMG(pagina, placa, renavam);
        assert.deepEqual(resultado.debitosIPVA, { ocorrencia: null, totalDebito: null });
        assert.deepEqual(resultado.debitosLicenciamento, { ocorrencia: null, totalDebito: 0 });
    }
});

test('apenas valor explícito a pagar com situação inequívoca compõe o saldo em centavos', async t => {
    const itens = [parcela('Parcela IPVA 1'), parcela('Parcela IPVA 2', 'Em aberto', 'Saldo a pagar', 'R$ 1.203,17'),
        parcela('Parcela IPVA 3', 'Em aberto', 'Saldo a pagar', 'R$ 105,91'), parcela('Licenciamento', 'Em análise')];
    const pagina = await abrir(t, [exercicio(2026, itens)]);
    const resultado = await lerExtratoSefMG(pagina, placa, renavam);
    assert.deepEqual(resultado.debitosIPVA, { ocorrencia: [
        { exercicio: 2026, descricao: 'Parcela IPVA 2', valor: 1203.17 }, { exercicio: 2026, descricao: 'Parcela IPVA 3', valor: 105.91 },
    ], totalDebito: 1309.08 });
    assert.deepEqual(resultado.debitosLicenciamento, { ocorrencia: null, totalDebito: null });
});

test('data de calendário inválida não serve para reaproveitar o extrato', async t => {
    const pagina = await abrir(t, [exercicio(2026, [parcela('Licenciamento')])], { data: '31/02/2026 às 00:00:00' });
    assert.equal((await lerExtratoSefMG(pagina, placa, renavam)).consultadoEm, null);
});

test('data fragmentada entre strong e seu pai conserva o instante da consulta nos dois navegadores', async t => {
    const { adaptarPaginaExtratoSefMG } = require('../dist/utils/paginaExtratoSefMG');
    for (const browser of [navegador, navegadorFirefox]) {
        const pagina = await abrir(t, [exercicio(2026, [parcela('Licenciamento')])], {}, browser);
        await pagina.$eval('main > strong', el => {
            el.outerHTML = '<header><div><strong>Consulta realizada</strong> em 04/12/2026 às 21:29:53!</div></header>';
        });
        const extrato = browser === navegador ? pagina : adaptarPaginaExtratoSefMG(pagina);
        assert.equal((await lerExtratoSefMG(extrato, placa, renavam)).consultadoEm, '2026-12-05T00:29:53.000Z');
    }
});

test('data fragmentada ambígua, em pai amplo ou com calendário inválido permanece desconhecida', async t => {
    const { adaptarPaginaExtratoSefMG } = require('../dist/utils/paginaExtratoSefMG');
    for (const cabecalho of [
        '<div><strong>Consulta realizada</strong> em 04/12/2026 às 21:29:53!</div>' +
            '<div><strong>Consulta realizada</strong> em 04/12/2026 às 21:30:00!</div>',
        '<div><strong>Consulta realizada</strong> em 04/12/2026 às 21:29:53!</div>' +
            '<strong>Consulta realizada em 04/12/2026 às 21:29:53!</strong>',
        '<div><strong>Consulta realizada</strong> em 04/12/2026 às 21:29:53! Histórico: 03/12/2026 às 20:00:00</div>',
        '<div><strong>Consulta realizada</strong> em 31/02/2026 às 21:29:53!</div>',
    ]) {
        const pagina = await abrir(t, [exercicio(2026, [parcela('Licenciamento')])], {}, navegadorFirefox);
        await pagina.$eval('main > strong', (el, html) => { el.outerHTML = '<header>' + html + '</header>'; }, cabecalho);
        assert.equal((await lerExtratoSefMG(adaptarPaginaExtratoSefMG(pagina), placa, renavam)).consultadoEm, null);
    }
});

test('não ignora um segundo cartão de licenciamento de tipo desconhecido', async t => {
    const linhas = [parcela('Licenciamento'), parcela('Licenciamento complementar', 'Pendente'), parcela('Cota única IPVA')];
    const pagina = await abrir(t, [exercicio(2026, linhas)]);
    const resultado = await lerExtratoSefMG(pagina, placa, renavam);
    assert.deepEqual(resultado.debitosLicenciamento, { ocorrencia: null, totalDebito: null });
    assert.equal(resultado.debitosIPVA.totalDebito, 0);
});

test('um cartão fiscal com título truncado invalida a leitura do exercício', async t => {
    const incompleto = parcela('Licenciamento').replace('<h5><span>Licenciamento</span></h5>', '');
    const pagina = await abrir(t, [exercicio(2026, [parcela('Licenciamento'), parcela('Cota única IPVA'), incompleto])]);
    await assert.rejects(lerExtratoSefMG(pagina, placa, renavam), { code: 'MG_SEF_EXTRATO_INVALIDO' });
});

test('exercício vazio ou duplicado invalida a cobertura', async t => {
    const conhecido = exercicio(2026, [parcela('Licenciamento')]);
    for (const anos of [[conhecido, conhecido], [conhecido, exercicio(2025, [])]]) {
        const pagina = await abrir(t, anos);
        await assert.rejects(lerExtratoSefMG(pagina, placa, renavam), { code: 'MG_SEF_EXTRATO_INVALIDO' });
    }
});

test('uma página sem a identificação do veículo não confirma saldo', async t => {
    const pagina = await navegador.newPage();
    t.after(() => pagina.close());
    await pagina.setContent('<main>Consulta em processamento</main>');
    await assert.rejects(lerExtratoSefMG(pagina, placa, renavam), { code: 'MG_SEF_EXTRATO_INVALIDO' });
});

test('Playwright lê as mesmas fixtures de saldo pago, cobrança e IPVA autuado que Puppeteer', async t => {
    const { adaptarPaginaExtratoSefMG } = require('../dist/utils/paginaExtratoSefMG');
    const pago = exercicio(2025, [parcela('Cota única IPVA (-3%)'), parcela('Licenciamento')]);
    const atrasado = exercicio(2026, [parcela('Parcela IPVA 1'), parcela('Parcela IPVA 2', 'Atrasado', 'Valor', 'R$ 111,17'),
        parcela('Parcela IPVA 3', 'Atrasado', 'Valor', 'R$ 87,91'), parcela('Licenciamento')]);
    const autuado = exercicio(2024, [parcela('IPVA', 'Autuado', 'Valor', ''), parcela('Licenciamento'),
        '<aside><h5>2024 - IPVA AUTUADO</h5><div><p>Processo tributário administrativo</p></div></aside>']);
    const tabela = tabelaDePagamento([[2026, '-', '-', 'R$ 111,17', 'R$ 87,91', '-', 'R$ 199,08']]);
    for (const [anos, opcoes] of [[[pago], {}], [[pago, atrasado], { tabela }], [[autuado, atrasado], { tabela }]]) {
        const paginaChromium = await abrir(t, anos, opcoes);
        const paginaFirefox = await abrir(t, anos, opcoes, navegadorFirefox);
        const esperado = await lerExtratoSefMG(paginaChromium, placa, renavam);
        assert.deepEqual(await lerExtratoSefMG(adaptarPaginaExtratoSefMG(paginaFirefox), placa, renavam), esperado);
        assert.equal(await paginaFirefox.evaluate(() => Boolean(window.clicouComprovante)), false);
    }
});

test('Playwright preserva a rejeição de identificação divergente e exercício incompleto', async t => {
    const { adaptarPaginaExtratoSefMG } = require('../dist/utils/paginaExtratoSefMG');
    for (const [anos, opcoes] of [
        [[exercicio(2026, [parcela('Licenciamento')])], { renavamExibido: '999999999' }],
        [[exercicio(2026, [])], {}],
    ]) {
        const pagina = await abrir(t, anos, opcoes, navegadorFirefox);
        await assert.rejects(lerExtratoSefMG(adaptarPaginaExtratoSefMG(pagina), placa, renavam), { code: 'MG_SEF_EXTRATO_INVALIDO' });
    }
});

test('adaptador Playwright aguarda visibilidade e conserva o prazo da espera', async t => {
    const { adaptarPaginaExtratoSefMG } = require('../dist/utils/paginaExtratoSefMG');
    const pagina = await navegadorFirefox.newPage();
    t.after(() => pagina.close());
    await pagina.setContent('<div id="extrato" hidden>Extrato</div>');
    const extrato = adaptarPaginaExtratoSefMG(pagina);
    await assert.rejects(extrato.waitForSelector('#extrato', { visible: true, timeout: 50 }), { name: 'TimeoutError' });
    await pagina.evaluate(() => { document.querySelector('#extrato').hidden = false; });
    await extrato.waitForSelector('#extrato', { visible: true, timeout: 1000 });
});
