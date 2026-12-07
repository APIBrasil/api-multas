const assert = require('node:assert/strict');
const { test } = require('node:test');

const entrada = { placa: 'AAA1A23', renavam: '00123456789' };
const preparada = { ...entrada, incluirPagas: false, dataInicial: '2016-12-04', dataFinal: '2026-12-04' };

/** Datas automáticas mudam à meia-noite, mas o pedido continua sendo o mesmo dentro das 24h. */
test('período padrão mantém a chave após a virada do dia e normaliza o ano de fabricação', () => {
    const { chaveConsultaPublica } = require('../dist/utils/chaveConsultaPublica');
    const diaSeguinte = { ...preparada, dataInicial: '2016-12-05', dataFinal: '2026-12-05' };
    assert.equal(chaveConsultaPublica(entrada, preparada), chaveConsultaPublica(entrada, diaSeguinte));
    assert.equal(chaveConsultaPublica({ ...entrada, anoFabricacao: '2020' }, preparada),
        chaveConsultaPublica({ ...entrada, anoFabricacao: 2020 }, diaSeguinte));
    assert.notEqual(chaveConsultaPublica({ ...entrada, anoFabricacao: 2020 }, preparada),
        chaveConsultaPublica({ ...entrada, anoFabricacao: 2021 }, diaSeguinte));
});

/** Uma seleção explícita de período nunca pode reutilizar o snapshot de outro intervalo. */
test('datas explícitas usam o período efetivo validado e diferem do pedido automático', () => {
    const { chaveConsultaPublica } = require('../dist/utils/chaveConsultaPublica');
    const explicita = { ...entrada, dataInicial: '2020-01-01', dataFinal: '2020-12-31' };
    const periodo = { ...preparada, dataInicial: '2020-01-01', dataFinal: '2020-12-31' };
    assert.notEqual(chaveConsultaPublica(explicita, periodo), chaveConsultaPublica(entrada, periodo));
    assert.notEqual(chaveConsultaPublica(explicita, periodo),
        chaveConsultaPublica({ ...explicita, dataFinal: '2021-01-31' }, { ...periodo, dataFinal: '2021-01-31' }));
    assert.equal(chaveConsultaPublica(explicita, periodo),
        chaveConsultaPublica({ ...explicita, dataInicial: '2019-01-01', anoFabricacao: 2020 }, periodo));
});

/** Mudar a origem ou o armazenamento do PDF não pode reutilizar um link antigo. */
test('configuração de publicação dos relatórios faz parte do isolamento do cache', t => {
    const { chaveConsultaPublica } = require('../dist/utils/chaveConsultaPublica');
    const originais = { PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL, PDF_STORAGE_DIR: process.env.PDF_STORAGE_DIR };
    t.after(() => {
        for (const [nome, valor] of Object.entries(originais)) {
            if (valor === undefined) delete process.env[nome];
            else process.env[nome] = valor;
        }
    });
    process.env.PUBLIC_BASE_URL = 'https://api.exemplo.test';
    process.env.PDF_STORAGE_DIR = '.cache/pdf-a';
    const inicial = chaveConsultaPublica(entrada, preparada);
    process.env.PUBLIC_BASE_URL = 'https://api.exemplo.test/v2';
    assert.notEqual(chaveConsultaPublica(entrada, preparada), inicial);
    process.env.PUBLIC_BASE_URL = 'https://api.exemplo.test';
    process.env.PDF_STORAGE_DIR = '.cache/pdf-b';
    assert.notEqual(chaveConsultaPublica(entrada, preparada), inicial);
});
