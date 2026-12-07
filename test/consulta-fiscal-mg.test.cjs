const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarConsultaFiscalMG, validarValidadeFiscal } = require('../dist/utils/consultaFiscalMG');

const placa = 'AAA1A23';
const renavam = '00000000001';
const instante = Date.parse('2026-06-12T15:00:00Z');
const hora = 60 * 60 * 1000;

function extrato(ipva = 0, licenciamento = 0, consultadoEm = new Date(instante).toISOString()) {
    return {
        consultadoEm, exercicios: [2026],
        debitosIPVA: { ocorrencia: null, totalDebito: ipva },
        debitosLicenciamento: { ocorrencia: null, totalDebito: licenciamento },
    };
}

function cenario() {
    let agora = instante;
    const chamadas = [];
    const respostas = [];
    const consultar = criarConsultaFiscalMG(async (...ids) => {
        chamadas.push(ids);
        assert.ok(respostas.length, 'a chamada à fonte precisa de uma resposta de teste');
        const proxima = respostas.shift();
        if (proxima instanceof Error) throw proxima;
        return proxima;
    }, () => agora);
    return { consultar, respostas, chamadas, avancar: (ms) => { agora += ms; } };
}

test('sem Renavam não abre consulta nem lê cache', async () => {
    const { consultar, chamadas } = cenario();
    assert.deepEqual(await consultar(placa), { resultado: null, status: 'renavam_necessario' });
    assert.deepEqual(chamadas, []);
});

test('consulta a fonte a cada pedido e os saldos mais recentes substituem os anteriores', async () => {
    const { consultar, respostas, chamadas } = cenario();
    const primeiro = extrato();
    const segundo = extrato(132.98, 10.20);
    respostas.push(primeiro, segundo, new Error('falha de rede'));
    assert.deepEqual(await consultar(placa, renavam), { status: 'ok', resultado: primeiro });
    assert.deepEqual(await consultar(placa, renavam), { status: 'ok', resultado: segundo });
    assert.deepEqual(await consultar(placa, renavam), { status: 'cache', resultado: segundo });
    assert.deepEqual(chamadas, Array(3).fill([placa, renavam]));
});

test('validade de uma hora conta da emissão, inclusive para uma resposta ao vivo', async () => {
    const { consultar, respostas, avancar } = cenario();
    const anterior = extrato(142, 0, new Date(instante - hora + 2).toISOString());
    respostas.push(anterior, new Error('offline'), new Error('offline'), anterior);
    assert.equal((await consultar(placa, renavam)).status, 'ok');
    avancar(1);
    assert.equal((await consultar(placa, renavam)).status, 'cache');
    avancar(1);
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_INDISPONIVEL', resultado: null });
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_EXTRATO_EXPIRADO', resultado: null });
});

test('horários futuros ou malformados invalidam o extrato recebido', async () => {
    const { consultar, respostas } = cenario();
    respostas.push(extrato(0, 0, new Date(instante + 1).toISOString()), extrato(0, 0, 'invalida'), new Error('offline'));
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_EXTRATO_EXPIRADO', resultado: null });
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_EXTRATO_INVALIDO', resultado: null });
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_INDISPONIVEL', resultado: null });
});

test('um extrato parcial invalida o completo anterior sem combinar os saldos', async () => {
    const { consultar, respostas } = cenario();
    const parcial = extrato(70.55, null);
    respostas.push(extrato(), parcial, new Error('rede indisponível'));
    await consultar(placa, renavam);
    assert.deepEqual(await consultar(placa, renavam), { status: 'parcial', resultado: parcial });
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_INDISPONIVEL', resultado: null });
});

test('sem data confirmada o extrato ao vivo é parcial e não fica em cache', async () => {
    const { consultar, respostas } = cenario();
    const semData = extrato(19, 27, null);
    respostas.push(extrato(), semData, new Error('rede indisponível'));
    await consultar(placa, renavam);
    assert.deepEqual(await consultar(placa, renavam), { status: 'parcial', resultado: semData });
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_INDISPONIVEL', resultado: null });
});

test('revalida a idade no envio mesmo após outras fontes demoradas', () => {
    for (const status of ['ok', 'cache', 'parcial']) {
        const resposta = { resultado: extrato(), status };
        assert.deepEqual(validarValidadeFiscal(resposta, instante + hora - 1), resposta);
        for (const agora of [instante - 1, instante + hora, instante + 3 * hora]) {
            assert.deepEqual(validarValidadeFiscal(resposta, agora), { status: 'MG_SEF_EXTRATO_EXPIRADO', resultado: null });
        }
    }
});

test('divergência de identidade invalida o cache e impede reutilização posterior', async () => {
    const { consultar, respostas } = cenario();
    const divergente = Object.assign(new Error('outra placa'), { code: 'MG_SEF_EXTRATO_INVALIDO' });
    respostas.push(extrato(), divergente, new Error('rede indisponível'));
    await consultar(placa, renavam);
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_EXTRATO_INVALIDO', resultado: null });
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_INDISPONIVEL', resultado: null });
});

test('verificação humana preserva o status original quando ainda não há um extrato válido', async (t) => {
    const navegacao = require('../dist/utils/consultaSefMG');
    t.mock.method(navegacao, 'descreverErroSefMG', () => ({ code: 'MG_SEF_VERIFICACAO' }));
    const { consultar, respostas } = cenario();
    const desafio = new Error('verificação necessária');
    const comprovante = extrato(0, 55);
    respostas.push(desafio, comprovante, desafio);
    assert.deepEqual(await consultar(placa, renavam), { status: 'MG_SEF_VERIFICACAO', resultado: null });
    await consultar(placa, renavam);
    assert.deepEqual(await consultar(placa, renavam), { status: 'cache', resultado: comprovante });
});

test('a placa e o Renavam precisam corresponder e o total de veículos é limitado', async () => {
    const { consultar, respostas } = cenario();
    respostas.push(extrato(), new Error('rede'), new Error('rede'));
    await consultar(placa, renavam);
    assert.equal((await consultar(placa, '00000000002')).resultado, null);
    assert.equal((await consultar('BBB1B22', renavam)).resultado, null);
    for (let i = 2; i <= 129; i++) {
        respostas.push(extrato());
        await consultar(placa, String(i).padStart(11, '0'));
    }
    respostas.push(new Error('rede'), new Error('rede'));
    assert.equal((await consultar(placa, renavam)).status, 'MG_SEF_INDISPONIVEL');
    assert.equal((await consultar(placa, '00000000129')).status, 'cache');
});

test('chamadas simultâneas para o mesmo veículo compartilham uma consulta e isolam veículos distintos', async () => {
    const pendentes = new Map();
    const chamadas = [];
    const consultar = criarConsultaFiscalMG((p, r) => {
        chamadas.push([p, r]);
        return new Promise((resolve) => pendentes.set(r, resolve));
    }, () => instante);
    const outro = '00000000002';
    const consultas = [consultar(placa, renavam), consultar(placa, renavam), consultar(placa, outro)];
    await Promise.resolve();
    assert.deepEqual(chamadas, [[placa, renavam], [placa, outro]]);
    pendentes.get(outro)(extrato(50));
    pendentes.get(renavam)(extrato(17));
    const resultados = await Promise.all(consultas);
    assert.deepEqual(resultados.map((r) => r.resultado.debitosIPVA.totalDebito), [17, 17, 50]);
});
