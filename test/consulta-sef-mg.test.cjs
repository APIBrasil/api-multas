const assert = require('node:assert/strict');
const { once } = require('node:events');
const { before, after, test } = require('node:test');
const express = require('express');
const { Camoufox } = require('camoufox');

const navegacao = require('../dist/utils/consultaSefMG');

let browser;
before(async () => {
    const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux';
    browser = await Camoufox({ headless: true, os, humanize: false });
});
after(async () => { await browser?.close(); });

async function portal(t, { desafio = false, liberarVerificacao = false, destino = '/resultado-renavam/', status = 200, redirecionar, redirecionarIntermediario } = {}) {
    const app = express();
    const recebidos = [];
    let pagamentos = 0;
    app.use(express.urlencoded({ extended: false }));
    app.get('/buscar-renavam/', (_req, res) => res.status(status).send(`
        <h1>Consultar IPVA e Taxa de Licenciamento</h1>
        <button onclick="this.remove(); document.querySelector('input').disabled = false">ACEITAR COOKIES ESSENCIAIS</button>
        <form method="POST" action="${destino}">
          <label for="outlined-basic">Digite o n° Renavam *</label>
          <input id="outlined-basic" disabled name="renavam" oninput="if (this.value.length === 11) {
             ${desafio ? "document.getElementById('controle').textContent='Confirme que você é humano'" : "document.getElementById('consulta').disabled = false"}
             ${liberarVerificacao ? "setTimeout(() => { document.getElementById('controle').textContent=''; document.getElementById('consulta').disabled=false; }, 150)" : ''}
          }">
          <span id="controle"></span>
          <button id="consulta" type="submit" disabled>CONSULTAR</button>
          <button type="submit" formaction="/pagamento">Gerar pagamento</button>
        </form>`));
    app.post('/resultado-renavam/', (req, res) => {
        recebidos.push({ ...req.body });
        if (redirecionar) return res.redirect(307, redirecionar);
        res.send('<h2>Dados do veículo</h2><h2>Detalhamento dos valores</h2>');
    });
    if (redirecionarIntermediario) app.post('/intermediario-renavam/', (_req, res) => res.redirect(307, redirecionarIntermediario));
    app.post('/pagamento', (_req, res) => { pagamentos++; res.sendStatus(400); });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const pagina = await browser.newPage();
    t.after(async () => {
        await pagina.close();
        await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    });
    const endereco = new URL('/buscar-renavam/', 'http://127.0.0.1:' + server.address().port);
    const consultar = () => navegacao.abrirExtratoSefMG(pagina, '01234567890', endereco, { prazo: desafio && !liberarVerificacao ? 5000 : 15000 });
    return { pagina, consultar, recebidos, pagamentos: () => pagamentos };
}

test('envia o Renavam com zero inicial somente pelo botão de consulta habilitado', async t => {
    const site = await portal(t);
    await site.consultar();
    assert.equal(new URL(site.pagina.url()).pathname, '/resultado-renavam/');
    assert.deepEqual(site.recebidos, [{ renavam: '01234567890' }]);
    assert.equal(site.pagamentos(), 0);
});

test('encerra o formulário antes do envio quando o portal solicita verificação humana', async t => {
    const site = await portal(t, { desafio: true });
    await assert.rejects(site.consultar, { code: 'MG_SEF_VERIFICACAO' });
    assert.deepEqual(site.recebidos, []);
    assert.equal(site.pagamentos(), 0);
});

test('aguarda a liberação automática do formulário sem intervenção manual', async t => {
    const site = await portal(t, { desafio: true, liberarVerificacao: true });
    await site.consultar();
    assert.deepEqual(site.recebidos, [{ renavam: '01234567890' }]);
    assert.equal(site.pagamentos(), 0);
});

test('rejeita a ação do formulário destinada a outra origem', async t => {
    const site = await portal(t, { destino: 'http://localhost:9/resultado-renavam/' });
    await assert.rejects(site.consultar, { code: 'MG_SEF_INDISPONIVEL' });
    assert.deepEqual(site.recebidos, []);
});

test('resposta HTTP de falha não é interpretada como saldo zero', async t => {
    const site = await portal(t, { status: 503 });
    await assert.rejects(site.consultar, { code: 'MG_SEF_INDISPONIVEL' });
    assert.deepEqual(site.recebidos, []);
});

test('um redirecionamento 307 não reenvia o Renavam para outro servidor', async t => {
    const externo = express();
    const recebidos = [];
    externo.use(express.urlencoded({ extended: false }));
    externo.post('/resultado-renavam/', (req, res) => { recebidos.push(req.body); res.sendStatus(200); });
    const servidor = externo.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(() => new Promise(resolve => { servidor.close(resolve); servidor.closeAllConnections(); }));
    const redirecionar = 'http://127.0.0.1:' + servidor.address().port + '/resultado-renavam/';
    const site = await portal(t, { redirecionar });
    await assert.rejects(site.consultar, { code: 'MG_SEF_INDISPONIVEL' });
    assert.deepEqual(recebidos, []);
});

test('um redirecionamento 307 intermediário na mesma origem não reenvia o Renavam a outra origem', async t => {
    const externo = express();
    const recebidos = [];
    externo.use(express.urlencoded({ extended: false }));
    externo.post('/resultado-renavam/', (req, res) => { recebidos.push(req.body); res.sendStatus(200); });
    const servidor = externo.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(() => new Promise(resolve => { servidor.close(resolve); servidor.closeAllConnections(); }));
    const redirecionarIntermediario = 'http://127.0.0.1:' + servidor.address().port + '/resultado-renavam/';
    const site = await portal(t, { redirecionar: '/intermediario-renavam/', redirecionarIntermediario });
    await assert.rejects(site.consultar, { code: 'MG_SEF_INDISPONIVEL' });
    assert.deepEqual(recebidos, []);
});
