const { strict: assert } = require('node:assert');
const { test } = require('node:test');
const { resolverPeriodoDiario } = require('../dist/utils/periodoDiarioMG');

const hoje = '2026-06-01';

/** Evita pesquisar antes da fabricação e preserva o intervalo explicitamente pedido. */
test('usa dez anos corridos sem presumir o ano de fabricação', () => {
    assert.deepEqual(resolverPeriodoDiario({}, hoje), {
        dataInicial: '2016-06-01', dataFinal: '2026-06-01',
    });
});

test('ajusta o dia bissexto ao último dia de fevereiro dez anos antes', () => {
    assert.deepEqual(resolverPeriodoDiario({}, '2024-02-29'), {
        dataInicial: '2014-02-28', dataFinal: '2024-02-29',
    });
});

test('aceita fabricação como inteiro ou texto de quatro dígitos', () => {
    for (const anoFabricacao of [2020, '2020']) {
        assert.deepEqual(resolverPeriodoDiario({ anoFabricacao }, hoje), {
            dataInicial: '2020-01-01', dataFinal: '2026-06-01',
        });
    }
});

test('fabricação antiga não amplia a janela padrão e aceita o ano atual', () => {
    assert.deepEqual(resolverPeriodoDiario({ anoFabricacao: 2000 }, hoje), {
        dataInicial: '2016-06-01', dataFinal: '2026-06-01',
    });
    assert.deepEqual(resolverPeriodoDiario({ anoFabricacao: '2026' }, hoje), {
        dataInicial: '2026-01-01', dataFinal: '2026-06-01',
    });
});

test('preserva datas manuais válidas mesmo fora da janela padrão', () => {
    const manual = { dataInicial: '2010-01-01', dataFinal: '2012-02-29' };
    assert.deepEqual(resolverPeriodoDiario(manual, hoje), manual);
    assert.deepEqual(resolverPeriodoDiario({ ...manual, anoFabricacao: 2009 }, hoje), manual);
});

test('limita o início manual ao primeiro dia do ano de fabricação', () => {
    assert.deepEqual(resolverPeriodoDiario({
        dataInicial: '2019-06-01', dataFinal: '2020-01-01', anoFabricacao: 2020,
    }, hoje), { dataInicial: '2020-01-01', dataFinal: '2020-01-01' });
});

test('rejeita intervalo inteiramente anterior à fabricação', () => {
    assert.equal(resolverPeriodoDiario({
        dataInicial: '2018-01-01', dataFinal: '2019-12-31', anoFabricacao: '2020',
    }, hoje), undefined);
});

test('rejeita anos inválidos ou futuros sem convertê-los em ausência', () => {
    for (const anoFabricacao of [null, true, {}, [], '', '2020 ', ' 2020', '20', '2020.0',
        '2e3', '0000', '0999', 0, 999, -2020, 2020.5, NaN, Infinity, 2027, '2027']) {
        assert.equal(resolverPeriodoDiario({ anoFabricacao }, hoje), undefined, String(anoFabricacao));
    }
});

test('rejeita datas incompletas, impossíveis ou invertidas antes de ajustar o início', () => {
    for (const entrada of [
        { dataInicial: '2020-01-01' },
        { dataFinal: '2020-01-01' },
        { dataInicial: null, dataFinal: null },
        { dataInicial: '2023-02-29', dataFinal: '2023-03-01' },
        { dataInicial: '2020-13-01', dataFinal: '2021-01-01' },
        { dataInicial: '01/01/2020', dataFinal: '2020-12-31' },
        { dataInicial: '2020-01-02', dataFinal: '2020-01-01', anoFabricacao: 2020 },
    ]) {
        assert.equal(resolverPeriodoDiario(entrada, hoje), undefined, JSON.stringify(entrada));
    }
});
