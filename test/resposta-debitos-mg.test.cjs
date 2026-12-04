const { strict: assert } = require('node:assert');
const { test } = require('node:test');
const {
    montarDadosDebitosMG, ocorrenciasDerMG, ocorrenciasDetranMG, ocorrenciasDiarioMG,
} = require('../dist/utils/respostaDebitosMG');

/** Ausência de consulta não pode virar saldo zero nem uma declaração de inexistência de débitos. */
test('mantém o contrato de data e distingue consulta desconhecida de lista vazia', () => {
    assert.deepEqual(montarDadosDebitosMG('TST1C34', '00000000001', null), {
        dadosDoVeiculo: { chassi: null, placa: 'TST1C34', renavam: '00000000001', totalDebito: null },
        debitosDPVAT: { ocorrencia: null, totalDebito: null },
        debitosIPVA: { ocorrencia: null, totalDebito: null },
        debitosLicenciamento: { ocorrencia: null, totalDebito: null },
        debitosMultas: { ocorrencia: null, quantidade: null, totalDebito: null },
        outrosDebitos: { ocorrencia: null, totalDebito: null },
        pdf: null,
        restricoes: null,
    });
    const vazio = montarDadosDebitosMG('TST1C34', null, []);
    assert.equal(vazio.dadosDoVeiculo.renavam, null);
    assert.deepEqual(vazio.debitosMultas, { ocorrencia: [], quantidade: 0, totalDebito: null });
});

test('não soma valores de autos para afirmar dívida exigível', () => {
    const ocorrencias = ocorrenciasDerMG([
        { numero_auto: 'DER000001', valor: 97.13 },
        { numero_auto: 'DER000002', valor: 195.23 },
    ]);
    const dados = montarDadosDebitosMG('TST1C34', null, ocorrencias);
    assert.equal(dados.debitosMultas.quantidade, 2);
    assert.equal(dados.debitosMultas.totalDebito, null);
    assert.equal(dados.dadosDoVeiculo.totalDebito, null);
});

test('DER preserva o número do auto e normaliza a data sem fabricar hora ou UF', () => {
    assert.deepEqual(ocorrenciasDerMG([{
        numero_auto: 'DER000001', data_infracao: '29/02/2024', descricao: 'Descrição fictícia',
        local: 'Rodovia de teste, km 10', valor: 97.13, publicacao_penalidade: '02/05/2024',
    }]), [{
        dataHoraMulta: '2024-02-29', dataVencimento: null, descricao: 'Descrição fictícia',
        fonte: 'DER-MG', identificador: 'DER000001', linhaDigitavel: null,
        local: 'Rodovia de teste, km 10', uf: null, valor: 97.13,
    }]);
});

test('datas impossíveis, valores ausentes e textos vazios permanecem null', () => {
    const [auto] = ocorrenciasDerMG([{
        numero_auto: '   ', data_infracao: '29/02/2023', descricao: '', local: '', valor: NaN,
    }]);
    assert.deepEqual(auto, {
        dataHoraMulta: null, dataVencimento: null, descricao: null, fonte: 'DER-MG',
        identificador: null, linhaDigitavel: null, local: null, uf: null, valor: null,
    });
});

test('preserva a hora informada na data e o valor numérico zero', () => {
    const autos = ocorrenciasDerMG([
        { data_infracao: '2024-02-29T14:35:00', valor: 0 },
        { data_infracao: '29/02/2024 14:35:00', valor: Infinity },
        { data_infracao: '2024-02-29T00:00:00-03:00' },
        { data_infracao: '29/02/2024' },
    ]);
    assert.deepEqual(autos.map(auto => [auto.dataHoraMulta, auto.valor]), [
        ['2024-02-29 14:35', 0], ['2024-02-29 14:35', null],
        ['2024-02-29 00:00', null], ['2024-02-29', null],
    ]);
});

/** O extrato pode listar multas de outras jurisdições: fonte não equivale ao local da infração. */
test('Detran não transforma processo em AIT nem atribui MG a multa estadual ou federal', () => {
    const multas = ocorrenciasDetranMG([
        { sequencia: '1', processo: 'AF00012345', descricao: 'Registro DER-SP', local: 'Rodovia paulista', valor: 200 },
        { sequencia: '2', processo: '0000002', descricao: 'Registro federal', local: 'BR de teste', valor: 100 },
    ]);
    assert.deepEqual(multas[0], {
        dataHoraMulta: null, dataVencimento: null, descricao: 'Registro DER-SP', fonte: 'DETRAN-MG',
        identificador: null, linhaDigitavel: null, local: 'Rodovia paulista', uf: null, valor: 200,
    });
    assert.equal(multas[1].identificador, null);
    assert.equal(multas[1].uf, null);
});

test('aceita a UF expressamente informada pela fonte sem deduzir pelo nome do órgão', () => {
    const [multa] = ocorrenciasDetranMG([{ descricao: 'Registro de teste', uf: 'sp' }]);
    assert.equal(multa.uf, 'SP');
    assert.equal(ocorrenciasDerMG([{ numero_auto: 'DER000001', uf: 'desconhecida' }])[0].uf, null);
});

test('Diário deduplica AITs de vários editais sem usar publicação como data de infração', () => {
    assert.deepEqual(ocorrenciasDiarioMG([
        { data: '2024-03-01', aitsDetran: ['AF00000001', 'AF00000002'] },
        { data: '2024-04-01', aitsDetran: ['AF00000001'] },
        { data: '2024-05-01' },
        { data: '2024-06-01', aitsDetran: [] },
    ]), [
        { dataHoraMulta: null, dataVencimento: null, descricao: null, fonte: 'DETRAN-MG', identificador: 'AF00000001', linhaDigitavel: null, local: null, uf: null, valor: null },
        { dataHoraMulta: null, dataVencimento: null, descricao: null, fonte: 'DETRAN-MG', identificador: 'AF00000002', linhaDigitavel: null, local: null, uf: null, valor: null },
    ]);
});
