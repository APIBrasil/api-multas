const { strict: assert } = require('node:assert');
const { test } = require('node:test');
const {
    montarDadosDebitosMG, ocorrenciasDerMG, ocorrenciasDetranMG, ocorrenciasDiarioMG,
} = require('../dist/utils/respostaDebitosMG');

/** Ausência de consulta não pode virar saldo zero nem uma declaração de inexistência de débitos. */
test('mantém o contrato de data e distingue consulta desconhecida de lista vazia', () => {
    assert.deepEqual(montarDadosDebitosMG('TST1C34', '00000000001', null), {
        dadosDoVeiculo: { chassi: null, placa: 'TST1C34', renavam: '00000000001', totalDebito: null, totalDebitoConhecido: null },
        debitosDPVAT: { ocorrencia: null, totalDebito: null },
        debitosIPVA: { ocorrencia: null, totalDebito: null, totalDebitoConhecido: null },
        debitosLicenciamento: { ocorrencia: null, totalDebito: null, totalDebitoConhecido: null },
        debitosMultas: { ocorrencia: null, quantidade: null, totalDebito: null, totalDebitoConhecido: null },
        outrosDebitos: { ocorrencia: null, totalDebito: null },
        pdf: null,
        restricoes: null,
    });
    const vazio = montarDadosDebitosMG('TST1C34', null, []);
    assert.equal(vazio.dadosDoVeiculo.renavam, null);
    assert.deepEqual(vazio.debitosMultas, { ocorrencia: [], quantidade: 0, totalDebito: null, totalDebitoConhecido: 0 });
});

test('inclui os saldos independentes do extrato sem inferir o DPVAT nem o total geral', () => {
    const fiscal = {
        exercicios: [2026],
        debitosIPVA: { ocorrencia: [{ exercicio: 2026, descricao: 'Parcela IPVA 3', valor: 365.21 }], totalDebito: 365.21 },
        debitosLicenciamento: { ocorrencia: null, totalDebito: 0 },
    };
    const dados = montarDadosDebitosMG('TST1C34', '00000000001', null, [], fiscal);
    assert.deepEqual(dados.debitosIPVA, { ...fiscal.debitosIPVA, totalDebitoConhecido: 365.21 });
    assert.deepEqual(dados.debitosLicenciamento, { ...fiscal.debitosLicenciamento, totalDebitoConhecido: 0 });
    assert.equal(dados.debitosDPVAT.totalDebito, null);
    assert.equal(dados.dadosDoVeiculo.totalDebito, null);
});

test('não soma valores de autos para afirmar dívida exigível', () => {
    const ocorrencias = ocorrenciasDerMG([
        { numero_auto: 'DER000001', valor: 97.13 },
        { numero_auto: 'DER000002', valor: 195.23 },
    ]);
    const dados = montarDadosDebitosMG('TST1C34', null, ocorrencias);
    assert.equal(dados.debitosMultas.quantidade, 2);
    assert.equal(dados.debitosMultas.totalDebito, null);
    assert.equal(dados.debitosMultas.totalDebitoConhecido, null);
    assert.equal(dados.dadosDoVeiculo.totalDebito, null);
});

/** Valores nominais não são saldo; somente cobranças explícitas já conciliadas entram no subtotal. */
test('soma valores a pagar de autos conciliados com o fiscal sem transformar subtotal em saldo nacional', () => {
    const autos = [
        { ...ocorrenciasDerMG([{ numero_auto: 'V123456789', valor: 130.16 }])[0], fonte: 'DETRAN-CE', orgaoAutuador: '106100', valorAPagar: 104.13 },
        { ...ocorrenciasDerMG([{ numero_auto: 'P987654321', valor: 195.23 }])[0], fonte: 'DETRAN-CE', orgaoAutuador: '000100', valorAPagar: 203.27 },
        ...ocorrenciasDerMG([{ numero_auto: 'HISTORICO001', valor: 999.99 }]),
    ];
    const antes = JSON.stringify(autos);
    const dados = montarDadosDebitosMG('TST1C34', '00000000001', autos, [], {
        exercicios: [2026],
        debitosIPVA: { ocorrencia: [{ exercicio: 2026, descricao: 'Parcela IPVA', valor: 10.1 }], totalDebito: 10.1 },
        debitosLicenciamento: { ocorrencia: null, totalDebito: 20.2 },
    });
    assert.equal(dados.debitosMultas.totalDebitoConhecido, 307.4);
    assert.equal(dados.dadosDoVeiculo.totalDebitoConhecido, 337.7);
    assert.equal(dados.debitosMultas.totalDebito, null);
    assert.equal(dados.dadosDoVeiculo.totalDebito, null);
    assert.equal(dados.debitosMultas.quantidade, 3);
    assert.equal(dados.debitosMultas.ocorrencia[1].orgaoAutuador, '000100');
    assert.equal(dados.debitosMultas.ocorrencia[1].valorAPagar, 203.27);
    assert.equal(JSON.stringify(autos), antes);
});

/** Ausência ou dados inválidos não podem virar zero; centavos conhecidos continuam somáveis. */
test('subtotal de multas distingue valores a pagar ausentes, inválidos, zero e centavos', () => {
    for (const { valores, esperado } of [
        { valores: [], esperado: 0 },
        { valores: [undefined, null, NaN, Infinity, -1, '10.00'], esperado: null },
        { valores: [0, null], esperado: 0 },
        { valores: [0.1, 0.2, null, -1], esperado: 0.3 },
    ]) {
        const autos = valores.map((valorAPagar, i) => ({
            ...ocorrenciasDerMG([{ numero_auto: 'TESTE' + i, valor: 195.23 }])[0], valorAPagar,
        }));
        const dados = montarDadosDebitosMG('TST1C34', null, autos);
        assert.equal(dados.debitosMultas.totalDebitoConhecido, esperado);
        assert.equal(dados.dadosDoVeiculo.totalDebitoConhecido, esperado);
        assert.equal(dados.debitosMultas.totalDebito, null);
    }
});

test('soma débitos fiscais conhecidos sem apresentar subtotal como saldo completo nem incluir autos sem saldo confirmado', () => {
    const fiscal = {
        exercicios: [2026, 2025, 2024, 2023, 2022],
        debitosIPVA: {
            ocorrencia: [
                { exercicio: 2026, descricao: 'Parcela IPVA 1', valor: 860.77 },
                { exercicio: 2026, descricao: 'Parcela IPVA 2', valor: 851.37 },
                { exercicio: 2026, descricao: 'Parcela IPVA 3', valor: 842.91 },
                { exercicio: 2025, descricao: 'Parcela IPVA 1', valor: 924.06 },
                { exercicio: 2025, descricao: 'Parcela IPVA 2', valor: 916.90 },
                { exercicio: 2025, descricao: 'Parcela IPVA 3', valor: 909.07 },
            ],
            totalDebito: null,
        },
        debitosLicenciamento: {
            ocorrencia: [
                { exercicio: 2026, descricao: 'Licenciamento', valor: 43.76 },
                { exercicio: 2025, descricao: 'Licenciamento', valor: 48.69 },
                { exercicio: 2024, descricao: 'Licenciamento', valor: 58.81 },
                { exercicio: 2023, descricao: 'Licenciamento', valor: 55.03 },
                { exercicio: 2022, descricao: 'Licenciamento', valor: 241.42 },
            ],
            totalDebito: 447.71,
        },
    };
    const autos = ocorrenciasDerMG([{ numero_auto: 'DER000001', valor: 195.23 }]);
    const dados = montarDadosDebitosMG('TST1C34', '00000000001', autos, [], fiscal);
    assert.equal(dados.debitosIPVA.totalDebitoConhecido, 5305.08);
    assert.equal(dados.debitosLicenciamento.totalDebitoConhecido, 447.71);
    assert.equal(dados.dadosDoVeiculo.totalDebitoConhecido, 5752.79);
    assert.equal(dados.debitosIPVA.totalDebito, null);
    assert.equal(dados.dadosDoVeiculo.totalDebito, null);
    assert.equal(dados.debitosMultas.totalDebito, null);
    assert.deepEqual(dados.debitosIPVA.ocorrencia, fiscal.debitosIPVA.ocorrencia);
});

test('total conhecido distingue saldo zero confirmado de ausência de saldo e não duplica valores já totalizados', () => {
    for (const { ipva, licenciamento, esperado } of [
        { ipva: { ocorrencia: null, totalDebito: null }, licenciamento: null, esperado: null },
        { ipva: { ocorrencia: null, totalDebito: 0 }, licenciamento: 0, esperado: 0 },
        { ipva: { ocorrencia: [{ exercicio: 2026, descricao: 'Parcela IPVA 1', valor: 365.21 }], totalDebito: 365.21 }, licenciamento: 0, esperado: 365.21 },
        { ipva: { ocorrencia: [{ exercicio: 2026, descricao: 'Parcela IPVA 1', valor: 0.1 }, { exercicio: 2026, descricao: 'Parcela IPVA 2', valor: 0.2 }], totalDebito: null }, licenciamento: null, esperado: 0.3 },
    ]) {
        const dados = montarDadosDebitosMG('TST1C34', null, null, [], {
            exercicios: [2026], debitosIPVA: ipva, debitosLicenciamento: { ocorrencia: null, totalDebito: licenciamento },
        });
        assert.equal(dados.dadosDoVeiculo.totalDebitoConhecido, esperado);
        assert.equal(dados.debitosIPVA.totalDebitoConhecido, esperado);
        assert.equal(dados.dadosDoVeiculo.totalDebito, null);
    }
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
