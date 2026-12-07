const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setImmediate: proximoTurno } = require('node:timers/promises');
const Module = require('node:module');
const path = require('node:path');
const { criarLimitadorNavegadores, navegadoresPublicos, usarContextoIsolado } = require('../dist/utils/limiteNavegadores');

function pendente() {
    let resolver;
    const promessa = new Promise(resolve => { resolver = resolve; });
    return { promessa, resolver };
}

/** Um lote não pode abrir mais navegadores simultâneos que o orçamento permite. */
test('limita cem operações concorrentes sem descartar resultados nem criar listeners de processo', async () => {
    assert.equal(typeof criarLimitadorNavegadores, 'function');
    const sinais = ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP'];
    const listeners = sinais.map(sinal => process.listenerCount(sinal));
    const limitador = criarLimitadorNavegadores(3);
    let ativos = 0;
    let pico = 0;
    const resultados = await Promise.all(Array.from({ length: 100 }, (_, indice) => limitador.executar(async () => {
        ativos++;
        pico = Math.max(pico, ativos);
        await proximoTurno();
        ativos--;
        return indice;
    })));
    assert.equal(pico, 3);
    assert.equal(ativos, 0);
    assert.deepEqual(resultados, Array.from({ length: 100 }, (_, indice) => indice));
    assert.deepEqual(sinais.map(sinal => process.listenerCount(sinal)), listeners);
});

/** Trabalho recém-chegado não pode ultrapassar consultas que já aguardam na fila. */
test('atende a fila em ordem de chegada mesmo quando operações terminam fora de ordem', async () => {
    const limitador = criarLimitadorNavegadores(2);
    const iniciadas = [];
    const conclusoes = Array.from({ length: 5 }, pendente);
    const operacoes = conclusoes.map((conclusao, indice) => limitador.executar(async () => {
        iniciadas.push(indice);
        await conclusao.promessa;
        return indice;
    }));
    await proximoTurno();
    assert.deepEqual(iniciadas, [0, 1]);
    conclusoes[1].resolver();
    await proximoTurno();
    assert.deepEqual(iniciadas, [0, 1, 2]);
    conclusoes[0].resolver();
    await proximoTurno();
    assert.deepEqual(iniciadas, [0, 1, 2, 3]);
    conclusoes[2].resolver();
    await proximoTurno();
    assert.deepEqual(iniciadas, [0, 1, 2, 3, 4]);
    conclusoes[3].resolver();
    conclusoes[4].resolver();
    assert.deepEqual(await Promise.all(operacoes), [0, 1, 2, 3, 4]);
});

/** Falhas de inicialização ou consulta não podem manter o orçamento ocupado indefinidamente. */
test('libera a vaga após erro síncrono e rejeição assíncrona', async () => {
    const limitador = criarLimitadorNavegadores(1);
    const erroInicial = new Error('Falha ao iniciar');
    await assert.rejects(limitador.executar(() => { throw erroInicial; }), erroInicial);
    const erroConsulta = new Error('Falha durante consulta');
    await assert.rejects(limitador.executar(async () => { throw erroConsulta; }), erroConsulta);
    assert.equal(await limitador.executar(async () => 'próxima consulta'), 'próxima consulta');
});

test('coletores que compartilham o singleton não excedem dois ciclos de navegador', async () => {
    let ativos = 0;
    let pico = 0;
    await Promise.all(Array.from({ length: 20 }, () => navegadoresPublicos.executar(async () => {
        ativos++;
        pico = Math.max(pico, ativos);
        await proximoTurno();
        ativos--;
    })));
    assert.equal(pico, 2);
    assert.equal(ativos, 0);
});

test('rejeita limites que deixariam a fila travada ou sem orçamento finito', () => {
    for (const limite of [0, -1, 1.5, NaN, Infinity]) assert.throws(() => criarLimitadorNavegadores(limite));
});

/** Estado de um veículo nunca deve reaparecer no contexto de outro, mesmo em consultas simultâneas. */
test('cria contextos distintos por veículo e fecha todos os recursos após o resultado', async () => {
    const contextos = new Set();
    let navegadoresAbertos = 0;
    const abrir = async () => {
        navegadoresAbertos++;
        return {
            newContext: async () => {
                const contexto = { veiculo: undefined, close: async () => { contextos.delete(contexto); } };
                contextos.add(contexto);
                return contexto;
            },
            close: async () => { navegadoresAbertos--; },
        };
    };
    const resultados = await Promise.all(['TST1A23', 'XYZ9B87'].map(placa => usarContextoIsolado(abrir, async contexto => {
        assert.equal(contexto.veiculo, undefined);
        contexto.veiculo = placa;
        await proximoTurno();
        return contexto.veiculo;
    })));
    assert.deepEqual(resultados, ['TST1A23', 'XYZ9B87']);
    assert.equal(contextos.size, 0);
    assert.equal(navegadoresAbertos, 0);
});

for (const etapa of ['contexto', 'consulta', 'fechamento do contexto']) {
    /** A falha de uma etapa não pode impedir o fechamento do navegador já iniciado. */
    test('fecha o navegador quando há falha em ' + etapa, async () => {
        const erro = new Error(etapa);
        let navegadorFechado = false;
        let contextoFechado = false;
        const abrir = async () => ({
            newContext: async () => {
                if (etapa === 'contexto') throw erro;
                return { close: async () => {
                    contextoFechado = true;
                    if (etapa === 'fechamento do contexto') throw erro;
                } };
            },
            close: async () => { navegadorFechado = true; },
        });
        await assert.rejects(usarContextoIsolado(abrir, async () => {
            if (etapa === 'consulta') throw erro;
            return 'resultado';
        }), erro);
        assert.equal(navegadorFechado, true);
        assert.equal(contextoFechado, etapa !== 'contexto');
    });
}

/** A vaga cobre launch, consulta e fechamento; liberá-la antes de close recria a explosão de processos. */
test('só libera o orçamento depois que o contexto e o navegador terminam de fechar', async () => {
    const limitador = criarLimitadorNavegadores(1);
    const fecharContexto = pendente();
    const fecharNavegador = pendente();
    let seguinteIniciada = false;
    const primeira = limitador.executar(() => usarContextoIsolado(async () => ({
        newContext: async () => ({ close: () => fecharContexto.promessa }),
        close: () => fecharNavegador.promessa,
    }), async () => 'primeira'));
    const segunda = limitador.executar(async () => { seguinteIniciada = true; return 'segunda'; });
    await proximoTurno();
    assert.equal(seguinteIniciada, false);
    fecharContexto.resolver();
    await proximoTurno();
    assert.equal(seguinteIniciada, false);
    fecharNavegador.resolver();
    assert.deepEqual(await Promise.all([primeira, segunda]), ['primeira', 'segunda']);
    assert.equal(seguinteIniciada, true);
});

test('falha ao lançar o navegador não bloqueia a próxima operação', async () => {
    const limitador = criarLimitadorNavegadores(1);
    await assert.rejects(limitador.executar(() => usarContextoIsolado(async () => { throw new Error('Launch falhou'); }, async () => 'não executar')), /Launch falhou/);
    assert.equal(await limitador.executar(async () => 'recuperado'), 'recuperado');
});

/** A integração da SEF deve preservar o limite específico e fechar recursos quando o portal falha. */
test('vinte consultas SEF simultâneas usam um navegador por vez e contextos separados', async () => {
    let ativos = 0;
    let pico = 0;
    let fechados = 0;
    const contextos = new Set();
    const contextosFechados = new Set();
    const Camoufox = async () => {
        ativos++;
        pico = Math.max(pico, ativos);
        return {
            newContext: async () => {
                const contexto = {
                    newPage: async () => ({
                        route: async () => {},
                        goto: async () => { await proximoTurno(); return { ok: () => false }; },
                        url: () => 'https://veiculosmg.fazenda.mg.gov.br/buscar-renavam/',
                        frames: () => [],
                        $eval: async () => false,
                    }),
                    close: async () => { contextosFechados.add(contexto); },
                };
                contextos.add(contexto);
                return contexto;
            },
            close: async () => { ativos--; fechados++; },
        };
    };
    // Somente o lançamento externo é substituído; a fila, navegação e limpeza reais permanecem.
    const arquivo = require.resolve('../dist/utils/consultaSefMG');
    const isolado = new Module(arquivo, module);
    isolado.filename = arquivo;
    isolado.paths = Module._nodeModulePaths(path.dirname(arquivo));
    const carregar = isolado.require.bind(isolado);
    isolado.require = pedido => pedido === 'camoufox' ? { Camoufox } : carregar(pedido);
    Module._extensions[path.extname(arquivo)](isolado, arquivo);

    const resultados = await Promise.allSettled(Array.from({ length: 20 }, () =>
        isolado.exports.sefMG.consultar('TST1A23', '01234567890')));
    assert.equal(pico, 1);
    assert.equal(ativos, 0);
    assert.equal(fechados, 20);
    assert.equal(contextos.size, 20);
    assert.deepEqual(contextosFechados, contextos);
    for (const resultado of resultados) {
        assert.equal(resultado.status, 'rejected');
        assert.equal(resultado.reason.code, 'MG_SEF_INDISPONIVEL');
    }
});
