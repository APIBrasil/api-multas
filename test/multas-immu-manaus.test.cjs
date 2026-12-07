const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
let coletor;
try { coletor = require('../dist/utils/multasImmuManaus'); } catch (erro) {
    if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

const placa = 'TST1C34';
const renavam = '00123456789';

function auto(alteracoes = {}) {
    return {
        orgaoAutuador: '202550', autoInfracao: 'MT00645942', uf: 'AM', placa, renavam,
        municipio: 'MANAUS', codMulta: '6041', codTipificacao: '2',
        descMulta: 'EXECUTAR OPERACAO DE CONVERSAO A ESQUERD',
        dataInfracao: '16/06/2020', horaInfracao: '13:21',
        localInfracao: 'AV. BRASIL X AV. DA COMPENSA, COMPENSA.',
        valorMulta: '306.86', situacaoMulta: 'NIP', isnAuto: '4533527',
        isnMulta: '113685', isnNotificacao: '11585670', nomeInfrator: 'Pessoa privada',
        cpfInfrator: 'DADO-PRIVADO', logradouroInfrator: 'Endereco privado',
        numEndInfrator: '1', cepInfrator: 'CEP-PRIVADO', ...alteracoes,
    };
}

function resposta(autos = [auto()]) {
    return { codigo: '0000', mensagem: 'SUCESSO', quantidade: String(autos.length), autos };
}

async function portal(t, opcoes = {}) {
    const app = express();
    const visitas = [];
    app.use((req, res) => {
        visitas.push({ metodo: req.method, caminho: req.path, parametros: req.query, headers: req.headers });
        if (opcoes.pendente) return;
        if (opcoes.redirect) return res.redirect(opcoes.redirect);
        res.status(opcoes.status || 200).type(opcoes.tipo || 'json').send(opcoes.resultado ?? resposta());
    });
    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const anterior = process.env.IMMU_MANAUS_URL;
    process.env.IMMU_MANAUS_URL = `http://127.0.0.1:${servidor.address().port}/api/v1/infracoes/consultar`;
    t.after(async () => {
        if (anterior === undefined) delete process.env.IMMU_MANAUS_URL;
        else process.env.IMMU_MANAUS_URL = anterior;
        servidor.closeAllConnections();
        await new Promise(resolve => servidor.close(resolve));
    });
    return { visitas, consultar: (p = placa, r = renavam) => {
        assert.equal(typeof coletor?.multasImmuManaus?.consultar, 'function', 'O adaptador IMMU Manaus deve estar disponível.');
        return coletor.multasImmuManaus.consultar(p, r);
    } };
}

/** Valor exibido e NIP não comprovam saldo atual; campos pessoais nunca devem sair do adaptador. */
test('consulta os autos públicos de Manaus sem transmitir credenciais nem transformar valor exibido em saldo', async t => {
    const { consultar, visitas } = await portal(t);
    assert.deepEqual(await consultar('tst-1c34'), {
        fonte: 'IMMU-MANAUS', quantidade: 1, totalAPagarConhecido: null,
        ocorrencias: [{
            dataHoraMulta: '2020-06-16 13:21', dataVencimento: null,
            descricao: 'EXECUTAR OPERACAO DE CONVERSAO A ESQUERD (6041-2)',
            fonte: 'IMMU-MANAUS', identificador: 'MT00645942', linhaDigitavel: null,
            local: 'AV. BRASIL X AV. DA COMPENSA, COMPENSA.', uf: 'AM',
            orgaoAutuador: '202550', valor: 306.86, valorAPagar: null,
        }],
    });
    assert.equal(visitas.length, 1);
    assert.equal(visitas[0].metodo, 'GET');
    assert.equal(visitas[0].caminho, '/api/v1/infracoes/consultar');
    assert.deepEqual({ ...visitas[0].parametros }, { codOrgao: '', renavam });
    assert.equal(visitas[0].headers.authorization, undefined);
    assert.equal(visitas[0].headers.cookie, undefined);
});

test('preserva um auto NA sem presumir penalidade nem dívida quitável', async t => {
    const { consultar } = await portal(t, { resultado: resposta([auto({ situacaoMulta: 'NA', valorMulta: '130.16' })]) });
    const resultado = await consultar();
    assert.equal(resultado.quantidade, 1);
    assert.equal(resultado.ocorrencias[0].valor, 130.16);
    assert.equal(resultado.ocorrencias[0].valorAPagar, null);
    assert.equal(resultado.totalAPagarConhecido, null);
});

/** Um RENAVAM válido não autoriza misturar a resposta de outra placa ou de outro órgão. */
test('rejeita resposta de outra placa, Renavam, UF, município ou órgão autuador', async t => {
    for (const alteracao of [
        { placa: 'ABC1D23' }, { renavam: '00987654321' }, { renavam: 123456789 },
        { uf: 'PA' }, { municipio: 'BELEM' }, { orgaoAutuador: '123456' },
    ]) await t.test(JSON.stringify(alteracao), async t => {
        const { consultar } = await portal(t, { resultado: resposta([auto(alteracao)]) });
        await assert.rejects(consultar, erro => coletor.descreverErroMultasImmuManaus(erro).code === 'IMMU_MANAUS_INVALID_RESPONSE');
    });
});

/** A lista só pode ser publicada quando a contagem confirma que todos os autos chegaram. */
test('recusa JSON truncado, resposta parcial, envelopes desconhecidos e vazio sem identidade', async t => {
    const casos = {
        jsonTruncado: '{"codigo":"0000","autos":[',
        parcial: { ...resposta(), quantidade: '2' },
        contagemNumerica: { ...resposta(), quantidade: 1 },
        contagemInvalida: { ...resposta(), quantidade: '1.0' },
        listaAusente: { codigo: '0000', mensagem: 'SUCESSO', quantidade: '0' },
        listaInvalida: { ...resposta(), autos: {} },
        itemInvalido: resposta([null]),
        semCodigo: { mensagem: 'SUCESSO', quantidade: '1', autos: [auto()] },
        codigoDesconhecido: { ...resposta(), codigo: '9999' },
        falhaDeclarada: { ...resposta(), mensagem: 'ERRO' },
        sucessoVazio: resposta([]),
        nenhumaNotificacao: { codigo: '0137', mensagem: 'NAO HA NOTIFICACOES A SER EMITIDAS PARA OS DADOS INFORMADOS CHAVE: 202550', quantidade: '0', autos: [] },
    };
    for (const [nome, resultado] of Object.entries(casos)) await t.test(nome, async t => {
        const { consultar } = await portal(t, { resultado });
        await assert.rejects(consultar, erro => coletor.descreverErroMultasImmuManaus(erro).code === 'IMMU_MANAUS_INVALID_RESPONSE');
    });
});

test('recusa datas impossíveis, hora inválida, identificação ausente e valores ambíguos', async t => {
    for (const alteracao of [
        { dataInfracao: '31/02/2026' }, { horaInfracao: '25:01' }, { horaInfracao: '' },
        { autoInfracao: '' }, { codMulta: '604' }, { codTipificacao: '22' },
        { descMulta: '' }, { localInfracao: '' }, { situacaoMulta: 'PAGO' }, { situacaoMulta: ['NIP'] },
        { valorMulta: '306,86' }, { valorMulta: '-1.00' }, { valorMulta: '306.861' },
        { valorMulta: 306.86 }, { valorMulta: '9007199254740993.00' },
    ]) await t.test(JSON.stringify(alteracao), async t => {
        const { consultar } = await portal(t, { resultado: resposta([auto(alteracao)]) });
        await assert.rejects(consultar, erro => coletor.descreverErroMultasImmuManaus(erro).code === 'IMMU_MANAUS_INVALID_RESPONSE');
    });
});

test('remove repetições idênticas do mesmo órgão e auto sem contar duas multas', async t => {
    const { consultar } = await portal(t, { resultado: resposta([auto(), auto()]) });
    const resultado = await consultar();
    assert.equal(resultado.quantidade, 1);
    assert.equal(resultado.ocorrencias.length, 1);
});

test('recusa repetições conflitantes em vez de escolher uma versão da multa', async t => {
    const { consultar } = await portal(t, { resultado: resposta([auto(), auto({ valorMulta: '400.00' })]) });
    await assert.rejects(consultar, erro => coletor.descreverErroMultasImmuManaus(erro).code === 'IMMU_MANAUS_INVALID_RESPONSE');
});

test('interrompe CAPTCHA, login e falhas HTTP sem tentar outro caminho', async t => {
    const casos = [
        [{ tipo: 'html', resultado: '<div class="g-recaptcha"></div>', status: 403 }, 'CAPTCHA_REQUIRED'],
        [{ tipo: 'html', resultado: '<script src="https://js.hcaptcha.com/1/api.js"></script>' }, 'CAPTCHA_REQUIRED'],
        [{ tipo: 'html', resultado: '<input type="password">' }, 'AUTH_REQUIRED'],
        [{ status: 401 }, 'AUTH_REQUIRED'],
        [{ redirect: '/login' }, 'AUTH_REQUIRED'],
        [{ status: 503 }, 'UNAVAILABLE'],
        [{ tipo: 'html', resultado: '<h1>Portal em manutenção</h1>' }, 'INVALID_RESPONSE'],
    ];
    for (const [opcoes, codigo] of casos) await t.test(codigo + JSON.stringify(opcoes), async t => {
        const { consultar, visitas } = await portal(t, opcoes);
        await assert.rejects(consultar, erro => coletor.descreverErroMultasImmuManaus(erro).code === `IMMU_MANAUS_${codigo}`);
        assert.equal(visitas.length, 1);
    });
});

test('valida entrada antes da rede e não expõe detalhes internos nos erros', async t => {
    const { consultar, visitas } = await portal(t);
    for (const entradas of [['TST', renavam], [placa, 123456789], [placa, '123456789'], [null, renavam]]) {
        await assert.rejects(() => consultar(...entradas), erro => {
            const descritor = coletor.descreverErroMultasImmuManaus(erro);
            return descritor.status === 400 && descritor.code === 'IMMU_MANAUS_INVALID_INPUT';
        });
    }
    assert.equal(visitas.length, 0);
    const descricao = coletor.descreverErroMultasImmuManaus(new Error('cookie-secreto'));
    assert.equal(descricao.status, 502);
    assert.equal(descricao.code, 'IMMU_MANAUS_UNAVAILABLE');
    assert.equal(JSON.stringify(descricao).includes('cookie-secreto'), false);
});

test('restringe configuração ao endpoint oficial ou à fixture local', async t => {
    const { consultar, visitas } = await portal(t);
    for (const url of [
        'https://example.invalid/api/v1/infracoes/consultar',
        'http://127.0.0.1/api/v1/infracoes/consultar?renavam=segredo',
        'http://usuario:senha@127.0.0.1/api/v1/infracoes/consultar',
        'http://127.0.0.1/api/v1/infracoes/pagar', 'invalida',
    ]) {
        process.env.IMMU_MANAUS_URL = url;
        await assert.rejects(consultar, erro => coletor.descreverErroMultasImmuManaus(erro).code === 'IMMU_MANAUS_INVALID_RESPONSE');
    }
    assert.equal(visitas.length, 0);
});

test('limita a resposta a 2 MiB antes de interpretar os autos', async t => {
    const { consultar } = await portal(t, { resultado: { ...resposta(), extra: 'x'.repeat(2 * 1024 * 1024) } });
    await assert.rejects(consultar, erro => coletor.descreverErroMultasImmuManaus(erro).code === 'IMMU_MANAUS_UNAVAILABLE');
});

test('limita a consulta a 15 segundos sem repetir a chamada externa', { timeout: 20000 }, async t => {
    const { consultar, visitas } = await portal(t, { pendente: true });
    const inicio = Date.now();
    await assert.rejects(consultar, erro => {
        const descritor = coletor.descreverErroMultasImmuManaus(erro);
        return descritor.status === 504 && descritor.code === 'IMMU_MANAUS_TIMEOUT';
    });
    assert.ok(Date.now() - inicio < 17500);
    assert.equal(visitas.length, 1);
});
