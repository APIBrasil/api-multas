const { strict: assert } = require('node:assert');
const { test } = require('node:test');
const { extrairAitsDetranMG } = require('../dist/utils/diarioMG');

const placa = 'TST1C34';

function registro(ait, placaPublicada = placa, orgao = '113100') {
    return `CNH: 00000000000 CPF: 00000000000 Processo 0000000 PAI,
        AIT nº ${ait}, Veículo Placa: ${placaPublicada}, Data/Hora 01/02/2022,
        12:00hs – Infração: INFRAÇÃO FICTÍCIA. Órgão Autuador:${orgao}
        Pontuação total:7.`;
}

/** Impede atribuir a uma placa o auto publicado para outra pessoa ou órgão. */
test('extrai somente os AITs do registro da placa e do DETRAN-MG', () => {
    const texto = [
        registro('AF00000001'),
        registro('AF00000002', 'TST9Z99'),
        registro('AF00000003', placa, '113200'),
        registro('AF00000004'),
        registro('AF00000001'),
    ].join('\n');

    assert.deepEqual(extrairAitsDetranMG(texto, placa), ['AF00000001', 'AF00000004']);
});

test('aceita o texto sem acentos do JSON oficial e normaliza apenas caixa e hífen da placa', () => {
    const texto = registro('AF00000001', 'TST-1C34').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    assert.deepEqual(extrairAitsDetranMG(texto, 'tst1c34'), ['AF00000001']);
});

test('não infere AIT a partir de trecho de busca sem órgão autuador', () => {
    assert.deepEqual(extrairAitsDetranMG('AIT nº AF00000001, Veículo Placa: TST1C34', placa), []);
});

test('não associa ao AIT o órgão do registro seguinte', () => {
    const semOrgao = registro('AF00000001').split('Órgão Autuador:')[0];
    assert.deepEqual(extrairAitsDetranMG(semOrgao + registro('AF00000002', 'TST9Z99'), placa), []);
});

for (const limite of ['CNH: 00000000000', 'CPF: 00000000000', 'Processo 0000000',
    'AIT nº AF00000002', 'Placa: TST9Z99', 'Endereço: local fictício', 'CEP: 00000-000',
    'Rua de Teste', 'Avenida de Teste', 'Rodovia de Teste', 'Bairro de Teste', 'Av. de Teste',
    'Nome: pessoa fictícia', 'Condutor: pessoa fictícia', 'Proprietário: pessoa fictícia']) {
    test(`não atravessa o limite de outro campo ou endereço: ${limite.split(':')[0]}`, () => {
        const texto = registro('AF00000001').replace('Órgão Autuador:', `${limite} Órgão Autuador:`);
        assert.deepEqual(extrairAitsDetranMG(texto, placa), []);
    });
}

test('rejeita registros com mais de um órgão em vez de escolher o que interessa', () => {
    const texto = registro('AF00000001').replace('Órgão Autuador:', 'Órgão Autuador:113200 Órgão Autuador:');
    assert.deepEqual(extrairAitsDetranMG(texto, placa), []);
});

test('não usa código do órgão presente em prosa ou em endereço', () => {
    const texto = registro('AF00000001', placa, '113200') + ' DETRAN/MG 113100';
    assert.deepEqual(extrairAitsDetranMG(texto, placa), []);
    assert.deepEqual(extrairAitsDetranMG(registro('AF00000001', placa, '1131000'), placa), []);
});

test('recusa placa mascarada, parcial ou diferente sem inferir equivalência', () => {
    for (const publicada of ['TST***4', 'TST1C340', 'TST1234']) {
        assert.deepEqual(extrairAitsDetranMG(registro('AF00000001', publicada), placa), []);
    }
    assert.deepEqual(extrairAitsDetranMG(registro('AF00000001'), 'TST1C3'), []);
});

test('recusa campo de AIT incompleto ou órgão sem encerramento do registro', () => {
    assert.deepEqual(extrairAitsDetranMG(registro('AF00000001').replace('AF00000001', '...'), placa), []);
    assert.deepEqual(extrairAitsDetranMG(registro('AF00000001').split('Pontuação total:')[0], placa), []);
});

test('recusa trecho com omissão entre placa e órgão que poderia ocultar outro registro', () => {
    for (const omissao of ['...', '…']) {
        assert.deepEqual(extrairAitsDetranMG(registro('AF00000001').replace('Órgão Autuador:', `${omissao} Órgão Autuador:`), placa), []);
    }
});

test('suporta quebra de linha entre os campos sem unir páginas ou registros', () => {
    const texto = registro('AF00000001').replace('Veículo Placa', 'Veículo\nPlaca').replace('Órgão Autuador', 'Órgão\nAutuador');
    assert.deepEqual(extrairAitsDetranMG(texto, placa), ['AF00000001']);
    assert.deepEqual(extrairAitsDetranMG('', placa), []);
});
