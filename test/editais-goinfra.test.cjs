const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const PDFDocument = require('pdfkit');
const coletor = require('../dist/utils/editaisGoinfra');

const placa = 'SDK0A10';
const intervalo = ['2023-01-01', '2023-12-31'];
const cabecalho = 'GOINFRA EDITAL DE NOTIFICAÇÃO DA AUTUAÇÃO POR INFRAÇÃO DE TRÂNSITO Nº174. O padrão de sequência de identificação é: placa, número do auto de infração, data da infração, código da infração/desdobramento e data de vencimento da notificação(data limite).';
const registro = 'SDK0A10, R023732421, 13/05/2023, 745/0, 11/07/2023.';
const edital = (overrides = {}) => ({ id: 762, edital_id: 634, gerado_edital: 1, identificacao: 'G0000E14', numero_edital: '174/2023', caminho: '/arquivos/edital_detran/AUTUACAO_1686826387.pdf', texto_site: null, data_geracao: '15/06/2023', data_publicacao: '16/06/2023', ...overrides });
const pagina = (props = {}) => ({ component: 'multas/index', props: { errors: {}, name: 'Editais de Multas e Notificações', arquivosUsuario: null, turnstileSiteKey: null, editais: [], mensagem: null, filtros: { placa: '', ano: '', numeroEdital: '', tipoNotificacao: null }, consultaFalha: null, ...props }, url: '/', version: 'teste' });

async function pdf(texto) {
    const doc = new PDFDocument();
    const partes = [];
    doc.on('data', parte => partes.push(parte));
    const fim = once(doc, 'end');
    doc.fontSize(10).text(texto);
    doc.end();
    await fim;
    return Buffer.concat(partes);
}

async function portal(t, opcoes = {}) {
    const app = express();
    app.use(express.urlencoded({ extended: false }));
    const consultas = [];
    const downloads = [];
    let ativos = 0;
    let maximoAtivos = 0;
    const arquivo = await pdf(opcoes.texto ?? `${cabecalho}\nOUT1234, R023732420, 13/05/2023, 745/0, 11/07/2023. ${registro}`);
    app.get('/', (req, res) => {
        res.setHeader('Set-Cookie', ['XSRF-TOKEN=csrf%2Bteste; Path=/', 'sessao=publica; Path=/; HttpOnly']);
        res.send(opcoes.html ?? `<script data-page="app" type="application/json">${JSON.stringify(pagina(opcoes.inicial))}</script>`);
    });
    app.post('/multas/buscar-edital', (req, res) => {
        consultas.push({ ...req.body });
        if (req.headers['x-xsrf-token'] !== 'csrf+teste' || !req.headers.cookie?.includes('sessao=publica') || req.headers['x-inertia'] !== 'true') return res.status(419).end();
        if (opcoes.redirect) return res.redirect(opcoes.redirect);
        const editais = opcoes.pdfsPorConsulta ? [edital({ caminho: `/arquivos/edital_detran/AUTUACAO_${consultas.length}.pdf` })] : [edital()];
        res.status(opcoes.status || 200).json(pagina({ editais, filtros: { placa, ano: '', numeroEdital: '', tipoNotificacao: null }, ...opcoes.resultado }));
    });
    app.get('/arquivos/edital_detran/:arquivo', (req, res) => {
        downloads.push(req.path);
        if (opcoes.pdfRedirect) return res.redirect(opcoes.pdfRedirect);
        ativos++;
        maximoAtivos = Math.max(maximoAtivos, ativos);
        setTimeout(() => { ativos--; res.type(opcoes.tipoPdf || 'pdf').send(arquivo); }, opcoes.atrasoPdf || 0);
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const anterior = process.env.GOINFRA_EDITAIS_URL;
    process.env.GOINFRA_EDITAIS_URL = `http://127.0.0.1:${server.address().port}/`;
    t.after(() => {
        if (anterior === undefined) delete process.env.GOINFRA_EDITAIS_URL;
        else process.env.GOINFRA_EDITAIS_URL = anterior;
        server.closeAllConnections();
        return new Promise(resolve => server.close(resolve));
    });
    return { consultas, downloads, maximoAtivos: () => maximoAtivos, descrever: coletor.descreverErroEditaisGoinfra, consultar: (datas = intervalo) => coletor.editaisGoinfra.consultar('sdk-0a10', ...datas) };
}

/** A associação placa/AIT é extraída do PDF; prazo de defesa e edital não podem virar dívida. */
test('consulta com sessão pública e associa somente o AIT da placa sem inventar saldo ou vencimento', async t => {
    const p = await portal(t);
    const resultado = await p.consultar();
    assert.equal(resultado.fonte, 'GOINFRA-EDITAIS');
    assert.equal(resultado.quantidade, 1);
    assert.equal(resultado.totalAPagarConhecido, null);
    assert.deepEqual(resultado.ocorrencias, [{ dataHoraMulta: '2023-05-13', dataVencimento: null, descricao: 'Enquadramento: 745/0', fonte: 'GOINFRA-EDITAIS', identificador: 'R023732421', linhaDigitavel: null, local: null, uf: 'GO', valor: null, valorAPagar: null, orgaoAutuador: null }]);
    assert.deepEqual(p.consultas, [{ placa }]);
});

test('filtra pela publicação e não baixa PDFs fora do período', async t => {
    const p = await portal(t);
    assert.equal((await p.consultar(['2024-01-01', '2024-12-31'])).quantidade, 0);
    assert.equal(p.downloads.length, 0);
});

test('deduplica o mesmo AIT repetido no PDF', async t => {
    const p = await portal(t, { texto: `${cabecalho}\n${registro}\n${registro}` });
    assert.equal((await p.consultar()).quantidade, 1);
});

test('reconhece ausência explícita de editais sem afirmar ausência de multas atuais', async t => {
    const p = await portal(t, { resultado: { editais: [], mensagem: 'Nenhum edital encontrado com os parâmetros informados.' } });
    assert.deepEqual(await p.consultar(), { fonte: 'GOINFRA-EDITAIS', ocorrencias: [], quantidade: 0, totalAPagarConhecido: null });
});

test('compartilha leitura de PDF em voo entre consultas simultâneas, sem manter cache após concluir', async t => {
    const p = await portal(t, { atrasoPdf: 30 });
    const resultados = await Promise.all([p.consultar(), p.consultar(), p.consultar()]);
    assert.deepEqual(resultados.map(item => item.quantidade), [1, 1, 1]);
    assert.equal(p.downloads.length, 1);
    await p.consultar();
    assert.equal(p.downloads.length, 2);
});

test('limita a dois downloads e parsers de PDFs diferentes por processo', async t => {
    const p = await portal(t, { pdfsPorConsulta: true, atrasoPdf: 40 });
    const resultados = await Promise.all([p.consultar(), p.consultar(), p.consultar(), p.consultar()]);
    assert.deepEqual(resultados.map(item => item.quantidade), [1, 1, 1, 1]);
    assert.equal(p.maximoAtivos(), 2);
});

for (const [nome, opcoes, codigo] of [
    ['CAPTCHA no HTML inicial', { html: '<div class="cf-turnstile">Confirme que é humano</div>' }, 'GOINFRA_EDITAIS_CAPTCHA_REQUIRED'],
    ['login no HTML inicial', { html: '<input type="password">' }, 'GOINFRA_EDITAIS_AUTH_REQUIRED'],
    ['Turnstile ativo antes da consulta', { inicial: { turnstileSiteKey: 'desafio-publico' } }, 'GOINFRA_EDITAIS_CAPTCHA_REQUIRED'],
    ['Turnstile ativado na resposta', { resultado: { turnstileSiteKey: 'desafio-publico' } }, 'GOINFRA_EDITAIS_CAPTCHA_REQUIRED'],
    ['consulta falhou', { resultado: { consultaFalha: true } }, 'GOINFRA_EDITAIS_INVALID_RESPONSE'],
    ['lista vazia sem confirmação', { resultado: { editais: [] } }, 'GOINFRA_EDITAIS_INVALID_RESPONSE'],
    ['resposta de outra placa', { resultado: { filtros: { placa: 'OUT1234' } } }, 'GOINFRA_EDITAIS_INVALID_RESPONSE'],
    ['PDF não contém placa consultada', { texto: `${cabecalho}\nOUT1234, R023732420, 13/05/2023, 745/0, 11/07/2023.` }, 'GOINFRA_EDITAIS_INVALID_RESPONSE'],
    ['linha da placa incompleta', { texto: `${cabecalho}\nSDK0A10, R023732421, 13/05/2023.` }, 'GOINFRA_EDITAIS_INVALID_RESPONSE'],
    ['AIT com data impossível', { texto: `${cabecalho}\n${registro.replace('13/05/2023', '31/02/2023')}` }, 'GOINFRA_EDITAIS_INVALID_RESPONSE'],
    ['AIT conflitante', { texto: `${cabecalho}\n${registro}\n${registro.replace('13/05/2023', '14/05/2023')}` }, 'GOINFRA_EDITAIS_INVALID_RESPONSE'],
    ['PDF externo', { resultado: { editais: [edital({ caminho: 'https://example.invalid/arquivo.pdf' })] } }, 'GOINFRA_EDITAIS_INVALID_RESPONSE'],
    ['redirecionamento do PDF', { pdfRedirect: 'https://example.invalid/arquivo.pdf' }, 'GOINFRA_EDITAIS_UNAVAILABLE'],
    ['HTTP indisponível', { status: 503 }, 'GOINFRA_EDITAIS_UNAVAILABLE'],
    ['redirecionamento da consulta', { redirect: 'https://example.invalid/' }, 'GOINFRA_EDITAIS_UNAVAILABLE'],
    ['HTML recebido como PDF', { tipoPdf: 'html' }, 'GOINFRA_EDITAIS_INVALID_RESPONSE'],
    ['mais PDFs que o orçamento', { resultado: { editais: [1, 2, 3, 4].map(n => edital({ caminho: `/arquivos/edital_detran/AUTUACAO_${n}.pdf` })) } }, 'GOINFRA_EDITAIS_LIMIT_EXCEEDED'],
]) {
    test(`não aceita ${nome} como resultado vazio ou parcial`, async t => {
        const p = await portal(t, opcoes);
        await assert.rejects(p.consultar(), erro => p.descrever(erro).code === codigo);
        if (nome === 'Turnstile ativo antes da consulta') assert.equal(p.consultas.length, 0);
    });
}
