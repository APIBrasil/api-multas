const assert = require('node:assert/strict');
const { test } = require('node:test');
const puppeteer = require('puppeteer');
const { lerAutosPublicados } = require('../dist/utils/lerAutosPublicados');

test('lê as referências depois da quarta e conserva a ordem das páginas', async t => {
    const browser = await puppeteer.launch({ headless: 'new' });
    t.after(() => browser.close());
    const referencias = [1, 2, 3, 4, 5].map(pagina => {
        const texto = pagina === 5
            ? 'AIT nº AF00012345, Veículo Placa: TST1C34, Data/Hora 01/04/2024, 12:00h – Infração: FICTÍCIA, Órgão Autuador:113100 Pontuação total:7.'
            : 'Outras publicações.';
        const html = `<main data-page-number="${pagina}" data-loaded="true"><div class="textLayer"><span>${texto}</span></div></main>`;
        return { pagina, url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) };
    });
    const resultado = await lerAutosPublicados(browser, referencias, 'TST1C34');
    assert.deepEqual(resultado.map(item => item.pagina), [1, 2, 3, 4, 5]);
    assert.deepEqual(resultado.map(item => item.aitsDetran), [[], [], [], [], ['AF00012345']]);
});

test('lê chassi integral apenas na ficha rotulada da placa pesquisada e preserva conflitos', async t => {
    const browser = await puppeteer.launch({ headless: 'new' });
    t.after(() => browser.close());
    const placa = 'TST1C34';
    const vin = '9BWAB1234CD567890';
    const outro = '9BWAB1234CD567891';
    const inicio = 'Fim da ficha anterior / Placa: TST-1C34';
    const fim = 'Chassi: ' + vin + ' Marca/Modelo: TESTE';
    const ficha = inicio + ' ' + fim;
    const casos = [
        [[[0, 0, inicio], [0, 12, fim]], [vin]],
        [[[0, 0, ficha.toLowerCase()], [0, 30, ficha]], [vin]],
        [[[0, 0, ficha], [0, 30, ficha.replace(vin, outro)]], [vin, outro]],
        [[[0, 0, inicio], [300, 12, fim]], undefined],
        [[[0, 0, inicio], [300, 0, fim]], undefined],
        [[[0, 0, inicio], [0, 40, fim]], undefined],
        [[[0, 0, inicio + ' / Lote 2 / ' + fim]], undefined],
        [[[0, 0, ficha.replace('TST-1C34', 'TST-1C35')]], undefined],
        [[[0, 0, ficha.replace(vin, '*************7890')]], undefined],
        [[[0, 0, ficha.replace(vin, 'XXXXXXXXXXXXX7890')]], undefined],
        [[[0, 0, ficha.replace(vin, vin + 'A')]], undefined],
        [[[0, 0, ficha.replace(vin, vin.replace('B', 'I'))]], undefined],
        [[[0, 0, 'Chassi Placa'], [0, 12, vin + ' ' + placa]], undefined],
    ];
    const referencias = casos.map(([linhas], i) => {
        const spans = linhas.map(([x, y, texto]) =>
            `<span style="position:absolute;left:${x}px;top:${y}px;font:10px/10px monospace">${texto}</span>`);
        const html = `<main data-page-number="${i + 1}" data-loaded="true"><div class="textLayer">${spans.join('')}</div></main>`;
        return { pagina: i + 1, url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) };
    });
    const resultado = await lerAutosPublicados(browser, referencias, placa);
    resultado.forEach((publicacao, i) => assert.deepEqual(publicacao.chassis, casos[i][1], 'página ' + (i + 1)));
});
