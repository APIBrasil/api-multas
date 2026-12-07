const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setTimeout: aguardar } = require('node:timers/promises');
const puppeteer = require('puppeteer').default;
const { derMg } = require('../dist/controllers/DERMGController');
const { mg } = require('../dist/controllers/MGController');
const { diarioMg } = require('../dist/controllers/DiarioMGController');
const { editaisDerMG } = require('../dist/utils/editaisDerMG');
const { situacaoMultaUberlandia } = require('../dist/utils/situacaoMultaUberlandia');

/** Requisições concorrentes devem dividir a capacidade da máquina e liberar cada navegador ao falhar. */
test('coletores distintos compartilham no máximo dois navegadores e fecham todos após falhas', async t => {
    let ativos = 0;
    let maximo = 0;
    let fechados = 0;
    t.mock.method(puppeteer, 'launch', async () => {
        maximo = Math.max(maximo, ++ativos);
        return {
            async newPage() {
                await aguardar(30);
                throw new Error('falha de página da fixture');
            },
            async close() { ativos--; fechados++; },
        };
    });
    const resultados = await Promise.allSettled([
        derMg.scrap('TST1C34', '00000000000'),
        mg.scrap('TST1C34', '00000000000'),
        diarioMg.scrap('TST1C34', '2024-01-01', '2024-12-31'),
        editaisDerMG.consultar('TST1C34'),
        derMg.scrap('TST2C34', '00000000001'),
        situacaoMultaUberlandia.consultar('TST1C34', '00000000000', 'TESTE12345'),
    ]);
    assert.ok(resultados.every(resultado => resultado.status === 'rejected' && resultado.reason.message === 'falha de página da fixture'));
    assert.equal(maximo, 2, 'a concorrência HTTP não deve multiplicar a quantidade de browsers de cada coletor');
    assert.equal(ativos, 0);
    assert.equal(fechados, resultados.length);
});
