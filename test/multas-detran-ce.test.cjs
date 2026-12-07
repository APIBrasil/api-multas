const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const axios = require('axios');
let coletor;
try { coletor = require('../dist/utils/multasDetranCE'); } catch (erro) {
    if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

const placa = 'TST1C34';
const renavam = '00123456789';
const cabecalhos = ['#', 'AIT', 'AIT Originária', 'Motivo', 'Data Infração', 'Data Vencimento', 'Valor', 'Valor a Pagar'];
function formulario() {
    return '<form action="/central/veiculos/login" method="post"><input name="authenticity_token" value="csrf-teste"><input name="veiculo[tipo_formulario]" value="1"><input name="veiculo[placa]"><input name="veiculo[renavam_chassi]"><input name="veiculo[chassi]"></form>';
}
function principal(identidade = placa, quantidade = 2, adicional = '') {
    const texto = quantidade === 0 ? 'Seu veículo não possui multas' : `O veículo possui <b>${quantidade} multas, CLIQUE AQUI</b> se deseja imprimir`;
    return `<h3>Serviços referentes ao veículo de placa <b>${identidade}</b></h3><div class="${quantidade === 0 ? '' : 'multas'} links-veiculo" data-placa="${identidade}" data-title="Veículo - Emissão de multas">${texto}</div>${adicional}`;
}
function linha(ait = 'V123456789', valor = '130,16', pagar = '104,13') {
    return [`<input type="checkbox" name="multas[${ait}]" value="106100*${ait}*7455*0" data-valor="${pagar.replace('.', '').replace(',', '.')}" class="multas">`, ait, '--', 'TRANSITAR EM VELOCIDADE SUPERIOR A MAXIMA PERMITIDA', '19/09/2026', '25/01/2027', `R$ ${valor}`, `R$ ${pagar}`];
}
function tabela(linhas = [linha(), linha('P987654321', '195,23', '203,27')], extra = '') {
    return `<form id="extrato_multas" action="/central/veiculos/emitir_extrato_multas" method="post"><table id="emissao-multas"><thead><tr>${cabecalhos.map(c => `<th>${c}</th>`).join('')}</tr></thead>${linhas.map(l => `<tr>${l.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}<tr><td colspan="7"><b>TOTAL</b></td><td id="total">R$ 0.00</td></tr></table></form>${extra}`;
}

async function portal(t, opcoes = {}) {
    const app = express();
    const visitas = [];
    const sessoes = new Map();
    let sequencia = 0;
    app.use(express.urlencoded({ extended: false }));
    app.use((req, res, next) => { visitas.push({ method: req.method, path: req.path, body: req.body }); next(); });
    app.get('/central/veiculos/detalhamento_servico', (req, res) => {
        if (req.query.codigo !== '0') return res.sendStatus(400);
        const id = String(++sequencia);
        sessoes.set(id, null);
        res.cookie('sessao', id, { httpOnly: true, path: '/central' });
        res.type('html').send(opcoes.formulario ?? formulario());
    });
    app.post('/central/veiculos/login', (req, res) => {
        const id = /(?:^|; )sessao=([^;]+)/.exec(req.headers.cookie || '')?.[1];
        if (!sessoes.has(id) || req.body.authenticity_token !== 'csrf-teste' || !/^\d{11}$/.test(req.body['veiculo[renavam_chassi]']) || req.body['veiculo[tipo_formulario]'] !== '1') return res.sendStatus(403);
        sessoes.set(id, req.body['veiculo[placa]']);
        if (opcoes.redirect) return res.redirect(opcoes.redirect);
        res.status(opcoes.loginStatus || 200).json(opcoes.login ?? { status: 'succ', errors: '' });
    });
    app.use('/central/veiculos', (req, res, next) => {
        const id = /(?:^|; )sessao=([^;]+)/.exec(req.headers.cookie || '')?.[1];
        req.placaDaSessao = sessoes.get(id);
        if (!req.placaDaSessao) return res.sendStatus(401);
        next();
    });
    app.get('/central/veiculos/principal', (req, res) => res.type('html').send(opcoes.principal ?? principal(req.placaDaSessao)));
    app.get('/central/veiculos/multas', (req, res) => res.status(opcoes.status || 200).type(opcoes.contentType || 'html').send(opcoes.multas ?? tabela()));
    app.post('/central/veiculos/emitir_extrato_multas', (_, res) => res.sendStatus(500));
    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const anterior = process.env.DETRAN_CE_URL;
    process.env.DETRAN_CE_URL = `http://127.0.0.1:${servidor.address().port}/central/`;
    t.after(async () => {
        if (anterior === undefined) delete process.env.DETRAN_CE_URL;
        else process.env.DETRAN_CE_URL = anterior;
        servidor.closeAllConnections();
        await new Promise(resolve => servidor.close(resolve));
    });
    return { visitas, consultar: (p = placa, r = renavam) => {
        assert.equal(typeof coletor?.multasDetranCE?.consultar, 'function', 'O coletor público CE deve estar disponível para recuperar os autos.');
        return coletor.multasDetranCE.consultar(p, r);
    } };
}

/** O valor nominal não pode ser confundido com o valor a pagar ou o zero do formulário ainda não selecionado. */
test('recupera autos da mesma sessão e soma somente os valores a pagar explícitos', async t => {
    const { consultar, visitas } = await portal(t);
    const resultado = await consultar('tst-1c34');
    assert.deepEqual(resultado, {
        fonte: 'DETRAN-CE', quantidade: 2, totalAPagarConhecido: 307.4,
        ocorrencias: [
            { identificador: 'V123456789', fonte: 'DETRAN-CE', orgaoAutuador: '106100', dataHoraMulta: '2026-09-19', dataVencimento: '2027-01-25', descricao: 'TRANSITAR EM VELOCIDADE SUPERIOR A MAXIMA PERMITIDA', valor: 130.16, valorAPagar: 104.13, uf: null, local: null, linhaDigitavel: null },
            { identificador: 'P987654321', fonte: 'DETRAN-CE', orgaoAutuador: '106100', dataHoraMulta: '2026-09-19', dataVencimento: '2027-01-25', descricao: 'TRANSITAR EM VELOCIDADE SUPERIOR A MAXIMA PERMITIDA', valor: 195.23, valorAPagar: 203.27, uf: null, local: null, linhaDigitavel: null },
        ],
    });
    assert.deepEqual(visitas.map(v => `${v.method} ${v.path}`), ['GET /central/veiculos/detalhamento_servico', 'POST /central/veiculos/login', 'GET /central/veiculos/principal', 'GET /central/veiculos/multas']);
    assert.equal(visitas[1].body['veiculo[renavam_chassi]'], renavam);
});

/** Uma ausência precisa ser declarada para o veículo reconhecido, sem inventar autos a partir de HTML vazio. */
test('aceita zero apenas quando a página identificada declara ausência de multas', async t => {
    const { consultar, visitas } = await portal(t, { principal: principal(placa, 0) });
    assert.deepEqual(await consultar(), { fonte: 'DETRAN-CE', ocorrencias: [], quantidade: 0, totalAPagarConhecido: 0 });
    assert.equal(visitas.length, 3);
});

/** Duas chamadas no mesmo processo não podem reutilizar a sessão do outro veículo. */
test('isola cookies de consultas simultâneas e confirma a identidade de cada principal', async t => {
    const { consultar } = await portal(t);
    const resultados = await Promise.all([consultar('TST1C34'), consultar('ABC1D23', '00987654321')]);
    assert.deepEqual(resultados.map(r => r.quantidade), [2, 2]);
});

/** Um item sem valor apurado continua desconhecido; valores conhecidos de outros autos permanecem somáveis. */
test('preserva valor nominal desconhecido e não trata valor a pagar ausente como zero', async t => {
    const incompleta = linha().map((c, i) => i === 0 ? c.replace('data-valor="104.13"', '') : [6, 7].includes(i) ? '--' : c);
    const { consultar } = await portal(t, { multas: tabela([incompleta, linha('P987654321', '195,23', '203,27')]) });
    const resultado = await consultar();
    assert.equal(resultado.ocorrencias[0].valor, null);
    assert.equal(resultado.totalAPagarConhecido, 203.27);
});

test('preserva total desconhecido quando nenhum auto tem valor a pagar informado', async t => {
    const semValor = linha().map((c, i) => i === 0 ? c.replace('data-valor="104.13"', '') : i === 7 ? '--' : c);
    const { consultar } = await portal(t, { principal: principal(placa, 1), multas: tabela([semValor]) });
    assert.equal((await consultar()).totalAPagarConhecido, null);
});

/** AITs podem coincidir entre órgãos; a identidade da cobrança inclui o código oficial do autuador. */
test('preserva órgãos distintos para o mesmo AIT e completa os seis dígitos do código', async t => {
    const outroOrgao = linha().map((c, i) => i === 0 ? c.replace('106100*', '100*') : c);
    const { consultar } = await portal(t, { multas: tabela([linha(), outroOrgao]) });
    const resultado = await consultar();
    assert.deepEqual(resultado.ocorrencias.map(o => [o.orgaoAutuador, o.identificador]), [['106100', 'V123456789'], ['000100', 'V123456789']]);
    assert.equal(resultado.totalAPagarConhecido, 208.26);
});

test('preserva valor a pagar zero sem substituir pelo nominal da multa', async t => {
    const { consultar } = await portal(t, { principal: principal(placa, 1), multas: tabela([linha('V123456789', '130,16', '0,00')]) });
    const resultado = await consultar();
    assert.equal(resultado.ocorrencias[0].valor, 130.16);
    assert.equal(resultado.ocorrencias[0].valorAPagar, 0);
    assert.equal(resultado.totalAPagarConhecido, 0);
});

for (const [nome, opcoes, codigo] of [
    ['CAPTCHA no formulário', { formulario: formulario() + '<div class="h-captcha"></div>' }, 'DETRAN_CE_CAPTCHA_REQUIRED'],
    ['CAPTCHA exigido na sessão', { login: { status: 'fail', errors: { captcha: ['Captcha deve ser selecionado'] } } }, 'DETRAN_CE_CAPTCHA_REQUIRED'],
    ['login pessoal', { formulario: '<form><input type="password"></form>' }, 'DETRAN_CE_AUTH_REQUIRED'],
    ['redirecionamento para autenticação', { redirect: 'https://sso.acesso.gov.br/' }, 'DETRAN_CE_AUTH_REQUIRED'],
    ['veículo não localizado', { login: { status: 'fail', errors: { error_message: 'Veículo não encontrado.' } } }, 'DETRAN_CE_VEHICLE_NOT_FOUND'],
    ['falha de serviço na sessão', { login: { status: 'fail', errors: { error_message: 'Serviço indisponível.' } } }, 'DETRAN_CE_UNAVAILABLE'],
    ['HTTP 503', { status: 503, multas: 'Serviço indisponível' }, 'DETRAN_CE_UNAVAILABLE'],
    ['formato inesperado', { contentType: 'json', multas: '{}' }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['placa divergente', { principal: principal('OUT1234') }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['Renavam divergente quando exibido', { principal: principal(placa, 2, '<p>Renavam: 00999999999</p>') }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['zero para placa divergente', { principal: principal('OUT1234', 0) }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['sessão sem principal reconhecido', { principal: '<h1>Bem vindo</h1>' }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['identidade sem contagem nem ausência', { principal: `<h3>Serviços referentes ao veículo de placa <b>${placa}</b></h3>` }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['tabela vazia', { multas: tabela([]) }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['retorno parcial diferente da contagem', { principal: principal(placa, 3) }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['AIT divergente do checkbox', { multas: tabela([linha().map((c, i) => i === 1 ? 'OUTRO1234' : c), linha('P987654321')]) }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['AIT duplicado', { multas: tabela([linha(), linha()]) }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['data impossível', { multas: tabela([linha().map((c, i) => i === 4 ? '31/02/2026' : c), linha('P987654321')]) }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['valor a pagar divergente do checkbox', { multas: tabela([linha().map((c, i) => i === 7 ? 'R$ 10,00' : c), linha('P987654321')]) }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['valor ilegível', { multas: tabela([linha().map((c, i) => i === 6 ? 'R$ indefinido' : c), linha('P987654321')]) }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['paginação não percorrida', { multas: tabela(undefined, '<a rel="next" href="?page=2">Próxima</a>') }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['formulário apontando outra origem', { formulario: formulario().replace('/central/veiculos/login', 'https://example.invalid/receber') }, 'DETRAN_CE_INVALID_RESPONSE'],
    ['tabela não reconhecida', { multas: '<table><tr><td>Sem dados</td></tr></table>' }, 'DETRAN_CE_INVALID_RESPONSE'],
]) {
    test(`não converte ${nome} em ausência de multas`, async t => {
        const { consultar } = await portal(t, opcoes);
        await assert.rejects(consultar, erro => coletor.descreverErroMultasDetranCE(erro).code === codigo);
    });
}

test('não envia entradas inválidas ou Renavam numérico à fonte', async t => {
    const { consultar, visitas } = await portal(t);
    for (const valores of [['TST1C340', renavam], [placa, '123'], [placa, 12345678901]]) {
        await assert.rejects(() => consultar(...valores), erro => coletor.descreverErroMultasDetranCE(erro).code === 'DETRAN_CE_INVALID_INPUT');
    }
    assert.equal(visitas.length, 0);
});

test('timeout e erro genérico preservam diagnóstico sem dados de veículo ou detalhes internos', async t => {
    const { consultar } = await portal(t);
    t.mock.method(axios, 'request', async () => { throw new axios.AxiosError('detalhe privado', 'ECONNABORTED'); });
    await assert.rejects(consultar, erro => {
        const descritor = coletor.descreverErroMultasDetranCE(erro);
        assert.equal(descritor.code, 'DETRAN_CE_TIMEOUT');
        assert.equal(descritor.status, 504);
        assert.ok(!descritor.message.includes('detalhe privado'));
        return true;
    });
    assert.equal(coletor.descreverErroMultasDetranCE(new Error('segredo')).code, 'DETRAN_CE_UNAVAILABLE');
});
