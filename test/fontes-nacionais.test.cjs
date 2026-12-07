const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setTimeout: aguardar } = require('node:timers/promises');

/** Falha de um portal não pode perder ocorrências válidas nem publicar zero em seu lugar. */
test('fontes nacionais consultam em paralelo e mantêm cobertura e erro separados', async t => {
    const { fontesNacionais } = require('../dist/utils/consultaFontesNacionais');
    const { editaisDerES } = require('../dist/utils/editaisDerES');
    const { editaisGoinfra } = require('../dist/utils/editaisGoinfra');
    const { multasSitBA } = require('../dist/utils/multasSitBA');
    const { multasImmuManaus } = require('../dist/utils/multasImmuManaus');
    const { multasSieSC } = require('../dist/utils/multasSieSC');
    const { diarioBoaVista } = require('../dist/utils/diarioBoaVista');
    const { editaisDerPE } = require('../dist/utils/editaisDerPE');
    const entrada = { placa: 'TST1C34', renavam: '00000000000', dataInicial: '2023-01-01', dataFinal: '2023-12-31', incluirPagas: false };
    const iniciadas = [];
    const chamadas = [
        [editaisDerES, 'es', [entrada.placa, entrada.dataInicial, entrada.dataFinal]],
        [editaisGoinfra, 'go', [entrada.placa, entrada.dataInicial, entrada.dataFinal]],
        [multasSitBA, 'ba', [entrada.placa, entrada.renavam]],
        [multasImmuManaus, 'am', [entrada.placa, entrada.renavam]],
        [multasSieSC, 'sc', [entrada.placa, entrada.renavam]],
        [diarioBoaVista, 'rr', [entrada.placa, entrada.dataInicial, entrada.dataFinal]],
        [editaisDerPE, 'pe', [entrada.placa, entrada.dataInicial, entrada.dataFinal]],
    ];
    for (const [coletor, nome, esperado] of chamadas) t.mock.method(coletor, 'consultar', async (...args) => {
        assert.deepEqual(args, esperado);
        iniciadas.push(nome);
        await aguardar(20);
        assert.equal(iniciadas.length, 7, 'todos os portais devem começar sem aguardar outro terminar');
        if (nome === 'go') throw new Error('Portal indisponível');
        if (nome === 'am') return {
            ocorrencias: [{ identificador: 'TESTE1234', fonte: 'IMMU-MANAUS', orgaoAutuador: '202550', uf: 'AM', valor: 195.23, valorAPagar: null }],
            quantidade: 1, totalAPagarConhecido: null,
        };
        if (nome === 'sc') return {
            ocorrencias: [{ identificador: 'SC12345678', fonte: 'SIE-SC', uf: 'SC', valor: null, valorAPagar: null }],
            quantidade: 1, totalAPagarConhecido: null,
        };
        if (nome === 'rr' || nome === 'pe') return {
            ocorrencias: [{ identificador: `${nome}12345678`, fonte: nome === 'rr' ? 'DOM-BOA-VISTA' : 'DER-PE-EDITAIS', uf: nome.toUpperCase(), valor: nome === 'pe' ? 130.16 : null, valorAPagar: null }],
            quantidade: 1, totalAPagarConhecido: null,
        };
        return { ocorrencias: [], quantidade: 0, totalAPagarConhecido: nome === 'ba' ? 0 : null };
    });
    const resultado = await fontesNacionais.consultar(entrada);
    assert.deepEqual(resultado.fontesConsultadas, ['DER-ES-EDITAIS', 'GOINFRA-EDITAIS', 'SIT-BA', 'IMMU-MANAUS', 'SIE-SC', 'DOM-BOA-VISTA', 'DER-PE-EDITAIS']);
    assert.equal(resultado.ocorrencias.length, 4);
    assert.equal(resultado.ocorrencias[0].fonte, 'IMMU-MANAUS');
    assert.equal(resultado.ocorrencias[0].valorAPagar, null);
    const [es, go, ba, am, sc, rr, pe] = resultado.resultadosPorFonte;
    assert.equal(es.quantidade, 0);
    assert.equal(es.totalAPagarConhecido, null);
    assert.equal(es.tipo, 'edital_historico');
    assert.deepEqual(es.periodoPublicacao, { dataInicial: entrada.dataInicial, dataFinal: entrada.dataFinal });
    assert.equal(go.status, 'indisponivel');
    assert.equal(go.quantidade, null);
    assert.equal(go.totalAPagarConhecido, null);
    assert.deepEqual(resultado.falhas, [go.codigo]);
    assert.match(go.codigo, /UNAVAILABLE$/);
    assert.equal(ba.status, 'consultada');
    assert.equal(ba.tipo, 'consulta_orgao');
    assert.equal(ba.quantidade, 0);
    assert.equal(ba.totalAPagarConhecido, 0);
    assert.equal(ba.periodoPublicacao, undefined);
    assert.equal(am.uf, 'AM');
    assert.equal(am.status, 'consultada');
    assert.equal(am.tipo, 'consulta_orgao');
    assert.equal(am.quantidade, 1);
    assert.equal(am.totalAPagarConhecido, null);
    assert.equal(am.periodoPublicacao, undefined);
    assert.equal(sc.uf, 'SC');
    assert.equal(sc.tipo, 'consulta_orgao');
    assert.equal(sc.status, 'consultada');
    assert.equal(sc.quantidade, 1);
    assert.equal(sc.totalAPagarConhecido, null);
    assert.equal(sc.periodoPublicacao, undefined);
    assert.equal(resultado.ocorrencias[1].fonte, 'SIE-SC');
    assert.equal(resultado.ocorrencias[1].valor, null);
    for (const fonte of [rr, pe]) {
        assert.equal(fonte.status, 'consultada');
        assert.equal(fonte.tipo, 'edital_historico');
        assert.equal(fonte.quantidade, 1);
        assert.equal(fonte.totalAPagarConhecido, null);
        assert.deepEqual(fonte.periodoPublicacao, { dataInicial: entrada.dataInicial, dataFinal: entrada.dataFinal });
    }
    assert.equal(rr.uf, 'RR');
    assert.equal(pe.uf, 'PE');
    assert.equal(resultado.ocorrencias[2].fonte, 'DOM-BOA-VISTA');
    assert.equal(resultado.ocorrencias[3].fonte, 'DER-PE-EDITAIS');
    assert.equal(resultado.ocorrencias[3].valorAPagar, null);
    assert.ok(resultado.resultadosPorFonte.every(item => item.cobertura && item.url && item.uf));
});
