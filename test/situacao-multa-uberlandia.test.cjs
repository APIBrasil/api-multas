const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
let api;
try { api = require('../dist/utils/situacaoMultaUberlandia'); } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

const prefixo = 'ctl00_ContentPlaceHolder1_dlGrid_ctl00_';
const campos = {
    txtPlaca: 'TST1C34', txtNroAuto: 'E200000001', txtSituacao: 'MULTA PAGA',
    TextBox5: '758-70', TextBox7: 'Descrição sintética da infração', TextBox6: '15/11/2025',
    TextBox15: '11:21:35', TextBox8: 'Via de teste', TextBox9: 'UBERLÂNDIA', TextBox14: '293,47',
};
const vazio = '<p>Não foi localizado nenhum registro para o critério informado</p>';

function detalhe(alteracoes = {}, omitir = []) {
    return Object.entries({ ...campos, ...alteracoes }).filter(([nome]) => !omitir.includes(nome))
        .map(([nome, valor]) => `<input readonly id="${prefixo}${nome}" value="${valor}">`).join('') +
        '<p>Nome de terceiro que não deve sair no retorno</p><a href="/boleto">Emitir boleto</a>';
}

async function consultar(t, opcoes = {}) {
    assert.ok(api, 'Falta a consulta pública de situação de multa');
    const app = express();
    app.use(express.urlencoded({ extended: false }));
    let enviados = 0;
    let boletos = 0;
    let nic = 0;
    const form = `<form method="post"><input id="txtLoginProtocoloOnlinePlaca" name="placa">
      <input id="txtLoginProtocoloOnlineRenavam" name="renavam">
      <input id="txtLoginProtocoloOnlineAutoInfracao" name="ait">
      <button id="btnAcessoProtocoloOnline">Consultar</button></form>`;
    app.get('/', (req, res) => res.status(opcoes.status || 200).send(`${opcoes.inicio || ''}
      <form method="post"><input type="password"><input type="hidden" name="__EVENTTARGET" value="LinkButton1"></form>
      <p>para consulta sem login <a id="LinkButton1" href="javascript:document.forms[0].submit()">clique aqui</a></p>`));
    app.post('/', (req, res) => {
        if (req.body.__EVENTTARGET === 'LinkButton1') {
            return res.send(`${opcoes.controle || ''}${form}${opcoes.dinamico ? `<script>
              document.querySelector('#txtLoginProtocoloOnlinePlaca').addEventListener('input', () => {
                const e=document.createElement('div');e.className='g-recaptcha';e.innerText='Confirme que é humano';document.body.append(e);
              },{once:true});</script>` : ''}`);
        }
        enviados++;
        assert.deepEqual({ ...req.body }, { placa: 'TST1C34', renavam: '01234567890', ait: 'E200000001' });
        res.redirect(opcoes.redirecionar || '/Home.aspx');
    });
    app.get('/Home.aspx', (req, res) => res.send('<a href="/Autos.aspx">» Multa</a><a href="/AutosNIC.aspx">» Multa NIC</a>'));
    app.get('/Autos.aspx', (req, res) => res.status(opcoes.statusAuto || 200).send(opcoes.html ?? detalhe(opcoes.campos, opcoes.omitir)));
    app.get('/AutosNIC.aspx', (req, res) => { nic++; res.send(opcoes.htmlNic || detalhe({ txtSituacao: 'MULTA A PAGAR', TextBox15: '00:00:00', TextBox8: '' })); });
    app.get('/boleto', (req, res) => { boletos++; res.send('Não deveria emitir'); });
    app.get('/login', (req, res) => res.send('<input type="password">'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const anterior = process.env.MG_UBERLANDIA_SITUACAO_URL;
    process.env.MG_UBERLANDIA_SITUACAO_URL = `http://127.0.0.1:${server.address().port}/?id=012801`;
    t.after(() => { if (anterior === undefined) delete process.env.MG_UBERLANDIA_SITUACAO_URL; else process.env.MG_UBERLANDIA_SITUACAO_URL = anterior; });
    try {
        return { resultado: await api.situacaoMultaUberlandia.consultar('tst-1c34', '01234567890', 'E200000001'), enviados, boletos, nic };
    } catch (error) {
        return { erro: api.descreverErroSituacaoMultaUberlandia(error), causa: error, enviados, boletos, nic };
    }
}

test('confirma multa paga pelo AIT e retorna apenas os nove campos públicos da ocorrência', async t => {
    const { resultado, enviados, boletos } = await consultar(t);
    assert.deepEqual(resultado, { situacao: 'paga', ocorrencia: {
        dataHoraMulta: '2025-11-15 11:21', dataVencimento: null,
        descricao: '758-70 - Descrição sintética da infração', fonte: 'SETTRAN-Uberlândia',
        identificador: 'E200000001', linhaDigitavel: null, local: 'Via de teste', uf: 'MG', valor: 293.47,
    } });
    assert.equal(enviados, 1);
    assert.equal(boletos, 0);
    assert.doesNotMatch(JSON.stringify(resultado), /terceiro|renavam|01234567890/);
});

for (const [rotulo, situacao] of [['MULTA A PAGAR', 'em_aberto'], ['MULTA EM ABERTO', 'em_aberto'], ['EM RECURSO', 'desconhecida'], ['PAGAMENTO EM PROCESSAMENTO', 'desconhecida']]) {
    test(`interpreta o rótulo literal ${rotulo} sem presumir pagamento`, async t => {
        const { resultado } = await consultar(t, { campos: { txtSituacao: rotulo } });
        assert.equal(resultado.situacao, situacao);
    });
}

test('consulta Multa NIC somente após vazio explícito e não inventa hora com zero e local vazio', async t => {
    const { resultado, nic, causa } = await consultar(t, { html: vazio });
    assert.ifError(causa);
    assert.equal(nic, 1);
    assert.equal(resultado.situacao, 'em_aberto');
    assert.equal(resultado.ocorrencia.dataHoraMulta, '2025-11-15');
    assert.equal(resultado.ocorrencia.local, null);
});

test('lê os campos desabilitados reais sem consultar botões nem dados de proprietário', async t => {
    const html = detalhe().replaceAll('readonly', 'disabled') +
        `<input type="button" id="${prefixo}btnBoleto" value="Emitir boleto">
         <input id="${prefixo}txtProprietario" value="Nome que não deve ser lido">`;
    const { resultado, causa } = await consultar(t, { html });
    assert.ifError(causa);
    assert.equal(resultado.situacao, 'paga');
    assert.doesNotMatch(JSON.stringify(resultado), /proprietario|Nome que não/);
});

for (const [nome, opcoes] of [
    ['outra placa', { campos: { txtPlaca: 'OUT1234' } }],
    ['outro AIT', { campos: { txtNroAuto: 'E200000002' } }],
    ['outro município', { campos: { TextBox9: 'PARÁ DE MINAS' } }],
    ['data impossível', { campos: { TextBox6: '31/02/2025' } }],
    ['resultado parcial', { omitir: ['TextBox6'] }],
    ['valor em formato desconhecido', { campos: { TextBox14: 'indisponível' } }],
    ['múltiplas linhas', { html: detalhe() + detalhe().replaceAll('_ctl00_', '_ctl01_') }],
    ['tela sem resultado nem vazio explícito', { html: '<p>Carregando dados</p>' }],
]) {
    test(`rejeita ${nome} sem publicar status`, async t => {
        const { erro, nic } = await consultar(t, opcoes);
        assert.equal(erro.code, 'UBERLANDIA_SITUACAO_CHANGED');
        assert.equal(nic, 0);
    });
}

for (const [nome, opcoes, code, enviados] of [
    ['captcha inicial', { inicio: '<div class="g-recaptcha">Confirme</div>' }, 'CAPTCHA_REQUIRED', 0],
    ['captcha no preenchimento', { dinamico: true }, 'CAPTCHA_REQUIRED', 0],
    ['login no caminho público', { controle: '<input type="password">' }, 'LOGIN_REQUIRED', 0],
    ['login após envio', { redirecionar: '/login' }, 'LOGIN_REQUIRED', 1],
    ['falha HTTP no auto', { statusAuto: 503 }, 'UNAVAILABLE', 1],
]) {
    test(`interrompe ${nome}`, async t => {
        const resposta = await consultar(t, opcoes);
        assert.equal(resposta.erro.code, `UBERLANDIA_SITUACAO_${code}`);
        assert.equal(resposta.enviados, enviados);
    });
}
