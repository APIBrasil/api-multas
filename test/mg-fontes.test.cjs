const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { setTimeout: aguardar } = require('node:timers/promises');
const express = require('express');
const axios = require('axios');
const routes = require('../dist/routes').default;
const { derMg } = require('../dist/controllers/DERMGController');
const { mg } = require('../dist/controllers/MGController');
const { diarioMg } = require('../dist/controllers/DiarioMGController');
const { editaisDerMG } = require('../dist/utils/editaisDerMG');
const { diarioUberlandia } = require('../dist/utils/diarioUberlandia');
const { acervoUberlandia } = require('../dist/utils/acervoUberlandia');
const { situacaoMultaUberlandia } = require('../dist/utils/situacaoMultaUberlandia');
const { diarioMunicipalAMM } = require('../dist/utils/diarioMunicipalAMM');

const token = 'token-local-das-fontes';
const veiculo = { placa: 'TST1C34', renavam: '00000000000' };
const periodo = { dataInicial: '2024-01-01', dataFinal: '2024-06-30' };
const auto = { numero_auto: 'DER000123', placa: veiculo.placa, descricao: 'Auto de teste', local: 'Trecho de teste', valor: 97.13 };
const multa = { sequencia: '1', processo: 'PROC-42', descricao: 'Multa de teste', local: 'Local de teste', valor: 150 };
const publicacoes = [
    { data: '2024-04-08', caderno: 'Diário do Executivo', pagina: 13, aitsDetran: ['AF00991234'] },
    { data: '2024-05-02', caderno: 'Diário do Executivo', pagina: 5, aitsDetran: [] },
    { data: '2024-06-03', caderno: 'Diário do Executivo', pagina: 22, aitsDetran: ['AF00991234'] },
];
const fontes = { der: derMg, detran: mg, diario: diarioMg };
const resultados = {
    der: { ...veiculo, fonte: 'DER-MG', autos: [auto] },
    detran: { ...veiculo, multas: [multa] },
    diario: { placa: veiculo.placa, fonte: 'Jornal Minas Gerais', filtros: periodo, parcial: false, publicacoes },
};

async function abrirApi(t, respostas = resultados, configurarPortal) {
    const chamadas = {};
    const consultasDeSituacao = t.mock.method(situacaoMultaUberlandia, 'consultar', async (...args) => {
        if (!respostas.situacaoUberlandia) throw new Error('Detalhes municipais indisponíveis no teste');
        return respostas.situacaoUberlandia(...args);
    }).mock;
    chamadas.acervoUberlandia = t.mock.method(acervoUberlandia, 'consultar', async () => {
        if (!respostas.acervoUberlandia) throw new Error('Acervo histórico indisponível no teste');
        return respostas.acervoUberlandia;
    }).mock;
    chamadas.amm = t.mock.method(diarioMunicipalAMM, 'consultar', async (...args) => {
        if (!respostas.amm) throw new Error('Diário dos Municípios indisponível no teste');
        return typeof respostas.amm === 'function' ? respostas.amm(...args) : respostas.amm;
    }).mock;
    chamadas.uberlandia = t.mock.method(diarioUberlandia, 'consultar', async (...args) => {
        if (!respostas.uberlandia) throw new Error('Diário municipal indisponível no teste');
        return typeof respostas.uberlandia === 'function' ? respostas.uberlandia(...args) : respostas.uberlandia;
    }).mock;
    chamadas.editaisDer = t.mock.method(editaisDerMG, 'consultar', async () => {
        if (!respostas.editaisDer) throw new Error('Portal de editais indisponível no teste');
        return respostas.editaisDer;
    }).mock;
    for (const [fonte, controlador] of Object.entries(fontes)) {
        chamadas[fonte] = t.mock.method(controlador, 'scrap', async (...args) => {
            const resposta = respostas[fonte];
            if (resposta instanceof Error) throw resposta;
            return typeof resposta === 'function' ? resposta(...args) : resposta;
        }).mock;
    }
    const app = express();
    app.use(express.json());
    app.use(routes);
    if (configurarPortal) configurarPortal(app);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    process.env.TOKEN = token;
    const origem = 'http://127.0.0.1:' + server.address().port;
    if (configurarPortal) process.env.MG_URL = origem + '/portal-estadual';
    async function consultar(body, credencial = token) {
        const resposta = await fetch(origem + '/multas/mg', {
            method: 'POST',
            headers: { 'content-type': 'application/json', token: credencial },
            body: JSON.stringify(body),
        });
        const dados = await resposta.json();
        if ((!body.fonte || body.fonte === 'todas') && [200, 502].includes(resposta.status)) {
            assert.deepEqual(Object.keys(dados).sort(), ['data', 'homolog']);
            assert.equal(dados.homolog, false);
            assert.deepEqual(Object.keys(dados.data).sort(), [
                'dadosDoVeiculo', 'debitosDPVAT', 'debitosIPVA', 'debitosLicenciamento', 'debitosMultas',
                'outrosDebitos', 'pdf', 'restricoes',
            ]);
        }
        return { status: resposta.status, dados };
    }
    return { consultar, chamadas, consultasDeSituacao };
}

test('login estadual mantém os autos do DER e os AITs confirmados pelo Diário', async t => {
    const { consultar, chamadas } = await abrirApi(t, { ...resultados, detran: mg.scrap.bind(mg) }, app => {
        app.get('/portal-estadual', (req, res) => res.send('<h1>Entrar com Gov.br</h1>'));
    });
    const { status, dados } = await consultar({ ...veiculo, ...periodo });

    assert.equal(status, 200);
    for (const nome of Object.keys(fontes)) assert.equal(chamadas[nome].callCount(), 1, nome);
    assert.deepEqual(dados.data.debitosMultas.ocorrencia.map(i => i.identificador).sort(), ['AF00991234', 'DER000123']);
});

test('falha do Diário conserva as infrações das fontes disponíveis', async t => {
    const { consultar, chamadas } = await abrirApi(t, { ...resultados, diario: new Error('Erro de transporte') });
    const { status, dados } = await consultar({ ...veiculo, ...periodo, fonte: 'todas' });

    assert.equal(status, 200);
    for (const nome of Object.keys(fontes)) assert.equal(chamadas[nome].callCount(), 1, nome);
    assert.deepEqual(dados.data.debitosMultas.ocorrencia.map(i => i.descricao).sort(), [auto.descricao, multa.descricao]);
});

test('resposta consolidada usa o chassi publicado para a placa mesmo quando não há AIT', async t => {
    const chassi = '9BWA12345RT000001';
    const { consultar } = await abrirApi(t, {
        diario: { ...resultados.diario, publicacoes: [{ chassis: [chassi] }, { chassis: [chassi] }] },
    });
    const { status, dados } = await consultar({ placa: veiculo.placa, chassi: '9BWA12345RT999999' });
    assert.equal(status, 200);
    assert.equal(dados.data.dadosDoVeiculo.chassi, chassi);
    assert.equal(dados.data.dadosDoVeiculo.totalDebito, null);
    assert.equal(dados.data.debitosMultas.quantidade, null);
});

test('chassis divergentes para as placas atual e anterior confirmada ficam inconclusivos', async t => {
    const { consultar } = await abrirApi(t, {
        ...resultados,
        der: { ...resultados.der, autos: [{ ...auto, placa: 'TST1234' }] },
        diario: async placa => ({ ...resultados.diario, placa, publicacoes: [
            { chassis: [placa === veiculo.placa ? '9BWA12345RT000001' : '9BWA12345RT000002'] },
        ] }),
    });
    const { dados } = await consultar(veiculo);
    assert.equal(dados.data.dadosDoVeiculo.chassi, null);
});

test('fontes indisponíveis retornam 502 com dados de débito desconhecidos', async t => {
    const { consultar, chamadas } = await abrirApi(t, {
        der: new Error('Falha local no DER'),
        detran: new Error('Falha local no Detran'),
        diario: new Error('Falha local no Jornal'),
    });
    const { status, dados } = await consultar({ ...veiculo, ...periodo });

    assert.equal(status, 502);
    for (const chamada of Object.values(chamadas)) assert.equal(chamada.callCount(), 1);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null });
});

test('somente DER vazio mantém a quantidade desconhecida quando as demais fontes falham', async t => {
    const { consultar, chamadas } = await abrirApi(t, {
        der: { ...resultados.der, autos: [] },
        detran: new Error('Falha local no Detran'),
        diario: new Error('Falha local no Jornal'),
    });
    const { status, dados } = await consultar({ ...veiculo, ...periodo });

    assert.equal(status, 200);
    for (const chamada of Object.values(chamadas)) assert.equal(chamada.callCount(), 1);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null });
});

test('extrato público do Detran confirma lista vazia e quantidade zero, conservando saldo desconhecido', async t => {
    const { consultar, chamadas } = await abrirApi(t, {
        der: new Error('Falha local no DER'),
        detran: { ...resultados.detran, multas: [] },
        diario: new Error('Falha local no Jornal'),
    });
    const { status, dados } = await consultar(veiculo);
    assert.equal(status, 200);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: [], quantidade: 0, totalDebito: null });
    for (const chamada of Object.values(chamadas)) assert.equal(chamada.callCount(), 1);
});

test('ano de fabricação limita o período encaminhado ao Diário na consulta conjunta', async t => {
    const { consultar, chamadas } = await abrirApi(t);
    const { status } = await consultar({
        ...veiculo, dataInicial: '2020-03-21', dataFinal: '2024-06-30', anoFabricacao: '2023',
    });

    assert.equal(status, 200);
    assert.equal(chamadas.diario.callCount(), 1);
    assert.deepEqual(chamadas.diario.calls[0].arguments, [veiculo.placa, '2023-01-01', '2024-06-30']);
});

test('a ordem das infrações é estável quando fontes diferentes terminam primeiro', async t => {
    let fonteMaisLenta = 'der';
    const respostas = {};
    for (const fonte of Object.keys(fontes)) {
        respostas[fonte] = async () => {
            if (fonte === fonteMaisLenta) await aguardar(20);
            return resultados[fonte];
        };
    }
    const { consultar } = await abrirApi(t, respostas);
    const primeira = await consultar(veiculo);
    fonteMaisLenta = 'diario';
    const segunda = await consultar(veiculo);
    assert.equal(primeira.status, 200);
    assert.equal(segunda.status, 200);
    assert.equal(primeira.dados.data.debitosMultas.ocorrencia.length, 3);
    assert.deepEqual(segunda.dados.data.debitosMultas.ocorrencia, primeira.dados.data.debitosMultas.ocorrencia);
});

for (const [descricao, parametros] of [
    ['placa inválida', { placa: '1234567' }],
    ['Renavam inválido', { renavam: 'abc' }],
    ['fonte desconhecida', { fonte: 'desconhecida' }],
    ['incluirPagas inválido', { incluirPagas: 'false' }],
    ['período incompleto', { dataInicial: '2024-02-01' }],
    ['data inexistente', { dataInicial: '2024-02-30', dataFinal: '2024-03-31' }],
    ['período anterior à fabricação', { ...periodo, anoFabricacao: 2025 }],
]) {
    test('consulta conjunta rejeita ' + descricao + ' antes de consultar qualquer fonte', async t => {
        const { consultar, chamadas } = await abrirApi(t);
        const { status } = await consultar({ ...veiculo, ...parametros });
        assert.equal(status, 400);
        for (const [fonte, chamada] of Object.entries(chamadas)) assert.equal(chamada.callCount(), 0, fonte);
    });
}

test('token inválido impede coleta em qualquer fonte', async t => {
    const { consultar, chamadas } = await abrirApi(t);
    const { status } = await consultar(veiculo, 'outro-token-de-teste');
    assert.equal(status, 401);
    for (const chamada of Object.values(chamadas)) assert.equal(chamada.callCount(), 0);
});

test('Renavam antigo com nove dígitos chega aos portais estaduais com os zeros iniciais', async t => {
    const { consultar, chamadas } = await abrirApi(t);
    const { status, dados } = await consultar({ placa: veiculo.placa, renavam: '123456789' });
    assert.equal(status, 200);
    assert.equal(dados.data.dadosDoVeiculo.renavam, '00123456789');
    for (const fonte of ['der', 'detran']) assert.equal(chamadas[fonte].calls[0].arguments[1], '00123456789');
});

for (const [nome, pedido] of [
    ['der', { ...veiculo, fonte: 'der' }],
    ['detran', { ...veiculo, fonte: 'detran' }],
    ['diario', { ...veiculo, ...periodo, fonte: 'diario' }],
]) {
    test('consulta explícita mantém o retorno individual de ' + nome, async t => {
        const { consultar, chamadas } = await abrirApi(t);
        const { status, dados } = await consultar(pedido);
        assert.equal(status, 200);
        assert.deepEqual(dados, resultados[nome]);
        for (const [fonte, chamada] of Object.entries(chamadas)) {
            assert.equal(chamada.callCount(), Number(fonte === nome), fonte);
        }
    });
}

for (const fonte of [undefined, 'todas']) {
    test('placa e Renavam consultam as três fontes ' + (fonte ? 'com fonte todas' : 'por padrão'), async t => {
        const { consultar, chamadas } = await abrirApi(t);
        const { status, dados } = await consultar({ ...veiculo, ...periodo, fonte });

        assert.equal(status, 200);
        for (const nome of Object.keys(fontes)) {
            assert.equal(chamadas[nome].callCount(), 1, nome);
        }
        assert.equal(dados.homolog, false);
        assert.deepEqual(dados.data.dadosDoVeiculo, { ...veiculo, chassi: null, totalDebito: null });
        assert.deepEqual(Object.keys(dados.data).sort(), [
            'dadosDoVeiculo', 'debitosDPVAT', 'debitosIPVA', 'debitosLicenciamento', 'debitosMultas',
            'outrosDebitos', 'pdf', 'restricoes',
        ]);
        assert.equal(dados.data.pdf, null);
        assert.equal(Object.hasOwn(dados, 'infracoes'), false);
        assert.equal(Object.hasOwn(dados, 'publicacoes'), false);
        assert.deepEqual(chamadas.der.calls[0].arguments, [veiculo.placa, veiculo.renavam]);
        assert.deepEqual(chamadas.detran.calls[0].arguments, [veiculo.placa, veiculo.renavam]);
        assert.deepEqual(chamadas.diario.calls[0].arguments, [veiculo.placa, periodo.dataInicial, periodo.dataFinal]);
        const { ocorrencia, quantidade, totalDebito } = dados.data.debitosMultas;
        assert.equal(quantidade, 3);
        assert.equal(totalDebito, null);
        assert.equal(ocorrencia.length, 3);
        const der = ocorrencia.find(i => i.identificador === auto.numero_auto);
        const detran = ocorrencia.find(i => i.descricao === multa.descricao);
        const diario = ocorrencia.find(i => i.identificador === 'AF00991234');
        assert.deepEqual([der.fonte, der.descricao, der.valor, der.local], ['DER-MG', auto.descricao, auto.valor, auto.local]);
        assert.deepEqual([detran.fonte, detran.identificador, detran.valor], ['DETRAN-MG', null, multa.valor]);
        assert.deepEqual([diario.fonte, diario.valor, diario.dataHoraMulta], ['DETRAN-MG', null, null]);
        const campos = ['dataHoraMulta', 'dataVencimento', 'descricao', 'fonte', 'identificador', 'linhaDigitavel', 'local', 'uf', 'valor'];
        for (const item of ocorrencia) {
            assert.deepEqual(Object.keys(item).sort(), campos);
            assert.equal(item.dataVencimento, null);
            assert.equal(item.linhaDigitavel, null);
        }
    });
}

for (const fonte of [undefined, 'todas']) {
    test('consulta combinada só por placa ' + (fonte || 'padrão') + ' preserva os autos encontrados sem consultar fontes que exigem Renavam', async t => {
        const { consultar, chamadas } = await abrirApi(t);
        const { status, dados } = await consultar({ placa: veiculo.placa, fonte });
        assert.equal(status, 200);
        assert.equal(dados.homolog, false);
        assert.equal(dados.data.dadosDoVeiculo.renavam, null);
        assert.equal(chamadas.diario.callCount(), 1);
        for (const nome of ['der', 'detran']) {
            assert.equal(chamadas[nome].callCount(), 0);
        }
        assert.deepEqual(dados.data.debitosMultas.ocorrencia.map(i => i.identificador), ['AF00991234']);
        assert.equal(dados.data.debitosMultas.quantidade, 1);
        assert.equal(dados.data.debitosMultas.totalDebito, null);
    });
}

test('Diário sem AIT e sem Renavam deixa a quantidade e as ocorrências desconhecidas', async t => {
    const { consultar } = await abrirApi(t, { ...resultados, diario: { ...resultados.diario, publicacoes: [] } });
    const { status, dados } = await consultar({ placa: veiculo.placa });
    assert.equal(status, 200);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null });
});

test('apenas placa com fontes públicas indisponíveis retorna 502 e conserva débito desconhecido', async t => {
    const { consultar, chamadas } = await abrirApi(t, { ...resultados, diario: new Error('Falha local no Jornal') });
    const { status, dados } = await consultar({ placa: veiculo.placa });

    assert.equal(status, 502);
    assert.equal(chamadas.diario.callCount(), 1);
    assert.equal(chamadas.editaisDer.callCount(), 1);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null });
    for (const nome of ['der', 'detran']) {
        assert.equal(chamadas[nome].callCount(), 0);
    }
});

test('consulta por placa encontra um auto no edital público do DER mesmo com Diário indisponível', async t => {
    const ocorrencia = { identificador: 'TESTE002', fonte: 'DER-MG', descricao: null, dataHoraMulta: null,
        valor: null, uf: null, local: null, linhaDigitavel: null, dataVencimento: null };
    const editaisDer = { cobertura: 'Editais do DER', publicacoes: [{ tipo: 'Autuação', quantidade: 1 }], ocorrencias: [ocorrencia] };
    const { consultar, chamadas } = await abrirApi(t, { ...resultados, diario: new Error(), editaisDer });
    const { status, dados } = await consultar({ placa: veiculo.placa });
    assert.equal(status, 200);
    assert.equal(chamadas.editaisDer.callCount(), 1);
    assert.deepEqual(chamadas.editaisDer.calls[0].arguments, [veiculo.placa]);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: [ocorrencia], quantidade: 1, totalDebito: null });
});

test('credencial e opções legadas mantêm a consulta restrita às fontes públicas', async t => {
    const tokenAnterior = process.env.DIRECTDATA_RENAINF_TOKEN;
    process.env.DIRECTDATA_RENAINF_TOKEN = 'credencial-de-teste';
    t.after(() => {
        if (tokenAnterior === undefined) delete process.env.DIRECTDATA_RENAINF_TOKEN;
        else process.env.DIRECTDATA_RENAINF_TOKEN = tokenAnterior;
    });
    const transporte = t.mock.method(axios, 'request', async () => {
        throw new Error('Tentativa de transporte externo no teste');
    });
    const { consultar, chamadas } = await abrirApi(t, { ...resultados, uberlandia: [] });
    for (const opcoes of [{}, { fallbackRenainf: true, consultarSaldos: true }]) {
        const { status, dados } = await consultar({ placa: veiculo.placa, ...opcoes });
        assert.equal(status, 200);
        assert.deepEqual(dados.data.debitosMultas.ocorrencia.map(m => m.identificador), ['AF00991234']);
        assert.equal(dados.data.debitosMultas.quantidade, 1);
        for (const grupo of ['dadosDoVeiculo', 'debitosMultas', 'debitosIPVA', 'debitosDPVAT', 'debitosLicenciamento', 'outrosDebitos']) {
            assert.equal(dados.data[grupo].totalDebito, null, grupo);
        }
    }
    assert.equal(chamadas.diario.callCount(), 2);
    assert.equal(chamadas.uberlandia.callCount(), 2);
    assert.equal(chamadas.editaisDer.callCount(), 2);
    assert.equal(chamadas.detran.callCount(), 0);
    assert.equal(chamadas.der.callCount(), 0);
    assert.equal(transporte.mock.callCount(), 0, 'as opções legadas não podem iniciar transporte comercial');
});

test('só a placa identifica automaticamente o órgão municipal e deduplica seu auto', async t => {
    const registro = { fonte: 'SETTRAN-Uberlândia', identificador: 'MUNIC0001', valor: 130.16,
        dataHoraMulta: '2025-02-10', dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: 'MG' };
    const { consultar, chamadas } = await abrirApi(t, { ...resultados, diario: new Error(), uberlandia: [registro, { ...registro }] });
    const { status, dados } = await consultar({ placa: veiculo.placa });
    assert.equal(status, 200);
    assert.deepEqual(chamadas.uberlandia.calls[0].arguments, [veiculo.placa]);
    assert.deepEqual(dados.data.debitosMultas.ocorrencia, [registro]);
    assert.equal(dados.data.debitosMultas.quantidade, 1);
});

test('um edital do Diário dos Municípios pode confirmar um auto apenas com a placa', async t => {
    const registro = { fonte: 'Município de teste', identificador: 'AUTO001', valor: 130.16,
        dataHoraMulta: '2024-05-21', dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: null };
    const { consultar, chamadas } = await abrirApi(t, { ...resultados, diario: new Error(), amm: [registro] });
    const { status, dados } = await consultar({ placa: veiculo.placa, ...periodo });
    assert.equal(status, 200);
    assert.deepEqual(chamadas.amm.calls[0].arguments, [veiculo.placa, periodo.dataInicial, periodo.dataFinal]);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: [registro], quantidade: 1, totalDebito: null });
});

test('edital de autuação e penalidade do acervo histórico chegam juntos à resposta por placa', async t => {
    const autoAntigo = { identificador: 'MUNIC0002', fonte: 'SETTRAN-Uberlândia', descricao: 'Conversão proibida',
        dataHoraMulta: '2023-04-26', uf: 'MG', valor: null, dataVencimento: null, linhaDigitavel: null, local: null };
    const { consultar, chamadas } = await abrirApi(t, { acervoUberlandia: [autoAntigo, { ...autoAntigo, valor: 195.23 }] });
    const janela = { dataInicial: '2023-01-01', dataFinal: '2023-12-31' };
    const { status, dados } = await consultar({ placa: veiculo.placa, ...janela });
    assert.equal(status, 200);
    assert.deepEqual(chamadas.acervoUberlandia.calls[0].arguments, [veiculo.placa, janela.dataInicial, janela.dataFinal]);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: [{ ...autoAntigo, valor: 195.23 }], quantidade: 1, totalDebito: null });
});

test('a consulta municipal elimina pagas e enriquece o mesmo AIT uma única vez por pedido', async t => {
    const publicado = { identificador: 'TEST123456', fonte: 'SETTRAN-Uberlândia', descricao: null,
        dataHoraMulta: '2024-01-10', uf: 'MG', valor: null, dataVencimento: null, linhaDigitavel: null, local: null };
    const segundo = { ...publicado, identificador: 'TEST000002', dataHoraMulta: '2024-01-10 11:21' };
    const { consultar, consultasDeSituacao } = await abrirApi(t, {
        uberlandia: [publicado], acervoUberlandia: [{ ...publicado }, segundo],
        situacaoUberlandia: async (_placa, _renavam, ait) => ({
            situacao: ait === publicado.identificador ? 'paga' : 'em_aberto',
            ocorrencia: { ...publicado, identificador: ait, descricao: 'Infração confirmada', valor: 195.23, local: 'Local do auto' },
        }),
    });
    const { dados } = await consultar(veiculo);
    assert.equal(consultasDeSituacao.callCount(), 2);
    assert.deepEqual(consultasDeSituacao.calls[0].arguments, [veiculo.placa, veiculo.renavam, publicado.identificador]);
    assert.deepEqual(dados.data.debitosMultas.ocorrencia.map(i => [i.identificador, i.local, i.valor]), [[segundo.identificador, 'Local do auto', 195.23]]);
    assert.equal(dados.data.debitosMultas.ocorrencia[0].dataHoraMulta, '2024-01-10 11:21');
    assert.equal(dados.data.debitosMultas.totalDebito, null);
    const historico = await consultar({ ...veiculo, incluirPagas: true });
    assert.equal(historico.dados.data.debitosMultas.quantidade, 2);
});

test('placa anterior confirmada no DER consulta os três diários e deduplica autos sem repetir fontes estaduais', async t => {
    const placaAnterior = 'TST1234';
    const municipal = { fonte: 'SETTRAN-Uberlândia', identificador: 'MUNIC0001', valor: 130.16,
        dataHoraMulta: '2024-05-21', dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: 'MG' };
    const outroMunicipal = { ...municipal, fonte: 'Município de teste', identificador: 'AMM0001' };
    const { consultar, chamadas } = await abrirApi(t, {
        ...resultados,
        der: { ...resultados.der, autos: [{ ...auto, placa: 'tst-1234' }, { ...auto, placa: placaAnterior }] },
        detran: new Error('Login estadual'),
        diario: async placa => ({ ...resultados.diario, placa, publicacoes: placa === placaAnterior
            ? [...publicacoes, { ...publicacoes[0], aitsDetran: ['AF00000002'] }] : publicacoes }),
        uberlandia: async () => [{ ...municipal }],
        amm: async placa => placa === placaAnterior ? [{ ...outroMunicipal }] : [],
    });
    const { status, dados } = await consultar({ ...veiculo, ...periodo });

    assert.equal(status, 200);
    for (const nome of ['diario', 'amm']) {
        assert.deepEqual(chamadas[nome].calls.map(c => c.arguments), [
            [veiculo.placa, periodo.dataInicial, periodo.dataFinal],
            [placaAnterior, periodo.dataInicial, periodo.dataFinal],
        ], nome);
    }
    assert.deepEqual(chamadas.uberlandia.calls.map(c => c.arguments), [[veiculo.placa], [placaAnterior]]);
    for (const nome of ['der', 'detran']) assert.equal(chamadas[nome].callCount(), 1, nome);
    assert.equal(chamadas.editaisDer.callCount(), 0);
    assert.equal(dados.data.dadosDoVeiculo.placa, veiculo.placa);
    assert.deepEqual(dados.data.debitosMultas.ocorrencia.map(i => i.identificador), [
        'DER000123', 'AF00991234', 'AF00000002', 'MUNIC0001', 'AMM0001',
    ]);
    assert.equal(dados.data.debitosMultas.quantidade, 5);
    assert.equal(dados.data.debitosMultas.totalDebito, null);
});

for (const [cenario, respostaDer, documento = veiculo.renavam] of [
    ['nenhum auto', { ...resultados.der, autos: [] }],
    ['somente placa atual', resultados.der],
    ['placa antiga de outro veículo', { ...resultados.der, autos: [{ ...auto, placa: 'TST1235' }] }],
    ['formato antigo inválido', { ...resultados.der, autos: [{ ...auto, placa: 'TST / 1234' }] }],
    ['Renavam divergente', { ...resultados.der, renavam: '99999999999', autos: [{ ...auto, placa: 'TST1234' }] }],
    ['resposta de outra placa', { ...resultados.der, placa: 'TST1C35', autos: [{ ...auto, placa: 'TST1234' }] }],
    ['DER indisponível', new Error('DER indisponível')],
    ['consulta sem Renavam', { ...resultados.der, autos: [{ ...auto, placa: 'TST1234' }] }, null],
]) {
    test('placa anterior não é inferida sem confirmação: ' + cenario, async t => {
        const { consultar, chamadas } = await abrirApi(t, { ...resultados, der: respostaDer });
        const { status } = await consultar({ placa: veiculo.placa, ...periodo,
            ...(documento && { renavam: documento }), placaAnterior: 'TST1234' });
        assert.equal(status, 200);
        for (const nome of ['diario', 'uberlandia', 'amm']) {
            assert.equal(chamadas[nome].callCount(), 1, nome);
            assert.equal(chamadas[nome].calls[0].arguments[0], veiculo.placa, nome);
        }
        for (const nome of ['der', 'detran']) assert.equal(chamadas[nome].callCount(), documento ? 1 : 0, nome);
    });
}

test('falhas dos diários na placa anterior preservam os autos já confirmados', async t => {
    const somenteAtual = resultado => async placa => {
        if (placa !== veiculo.placa) throw new Error('Diário indisponível na consulta anterior');
        return resultado;
    };
    const { consultar, chamadas } = await abrirApi(t, {
        ...resultados,
        der: { ...resultados.der, autos: [{ ...auto, placa: 'TST1234' }] },
        diario: somenteAtual(resultados.diario),
        uberlandia: somenteAtual([]),
        amm: somenteAtual([]),
    });
    const { status, dados } = await consultar({ ...veiculo, ...periodo });
    assert.equal(status, 200);
    for (const nome of ['diario', 'uberlandia', 'amm']) assert.equal(chamadas[nome].callCount(), 2, nome);
    assert.deepEqual(dados.data.debitosMultas.ocorrencia.map(i => i.identificador), ['DER000123', null, 'AF00991234']);
    assert.equal(dados.data.debitosMultas.totalDebito, null);
});
