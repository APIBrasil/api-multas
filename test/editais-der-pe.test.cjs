const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const PDFDocument = require('pdfkit');
const coletor = require('../dist/utils/editaisDerPE');

const periodo = ['2026-11-19', '2026-11-19'];
const placa = 'SDK0A10';
const registro = 'SDK0A10/MA, 30/08/2026, QD4448813, 7455 - 0(Art. 218, Inc. I)';
const outro = 'OUT1234/PE, 29/08/2026, QD4448812, 7463 - 0(Art. 218, Inc. II)';
const raiz = fase => `/transito-menu/notificacao-de-${fase}`;
const caminho = (fase, numero = 191) => `/images/transito/notificacao_de_${fase}/2026/${numero}_Edital.pdf`;
const item = (fase, alterar = {}) => ({ fase, url: caminho(fase, fase === 'autuacao' ? 191 : 142), data: '19.11.2026', ...alterar });

async function pdf(fase, opcoes = {}) {
    const documento = new PDFDocument({ size: 'A4', margin: 0 });
    const partes = [];
    documento.on('data', parte => partes.push(parte));
    const encerrado = once(documento, 'end');
    const paginas = opcoes.paginas || [[`${registro}${fase === 'penalidade' ? ', R$ 130,16' : ''}.`]];
    paginas.forEach((linhas, indice) => {
        if (indice) documento.addPage();
        documento.fontSize(10).text('OBS.: Para localizar seu veículo, pressione a tecla Ctrl + F,', 100, 35);
        documento.text('Digite sua placa e aperte Enter', 200, 55);
        if (!indice) {
            documento.text(opcoes.orgao || 'DEPARTAMENTO DE ESTRADAS DE RODAGEM DO ESTADO DE PERNAMBUCO', 50, 85);
            documento.text(`EDITAL DE NOTIFICAÇÃO ${fase === 'autuacao' ? 'DE AUTUAÇÃO' : 'DA PENALIDADE'} DE MULTA POR INFRAÇÃO DE TRÂNSITO`, 50, 110);
            documento.text('PLACA/UF, DATA DA INFRAÇÃO, Nº DO AUTO DE INFRAÇÃO E CÓDIGO DA INFRAÇÃO COM DESDOBRAMENTO', 50, 140);
            documento.text(`(AMPARO LEGAL)${fase === 'penalidade' ? ' e o VALOR' : ''}:`, 50, 170);
        }
        const y = indice ? 95 : 200;
        linhas.forEach((linha, n) => documento.fontSize(8).text(linha, 50, y + n * 18, { width: 500, lineBreak: false }));
        if (indice === paginas.length - 1 && !opcoes.semAssinatura) {
            documento.fontSize(10).text('NOME DO RESPONSAVEL', 220, y + linhas.length * 18 + 30);
            documento.text('DIRETOR-PRESIDENTE', 230, y + linhas.length * 18 + 45);
        }
        if (!opcoes.semRodape) documento.fontSize(8).text(`NOTIFICAÇÃO DA ${fase.toUpperCase()} PUBLICADA EM DOE ${opcoes.publicacao || '19.11.2026'}${fase === 'autuacao' ? `. ${indice + 1}` : ''}`, 50, 780);
    });
    documento.end();
    await encerrado;
    return Buffer.concat(partes);
}

async function portal(t, opcoes = {}) {
    const app = express();
    const downloads = [];
    let anunciarDownload;
    let anunciarFechamento;
    const primeiroDownload = new Promise(resolve => { anunciarDownload = resolve; });
    const conexaoFechada = new Promise(resolve => { anunciarFechamento = resolve; });
    const selecionados = opcoes.editais || [item('autuacao'), item('penalidade')];
    const pdfs = {};
    for (const fase of ['autuacao', 'penalidade']) {
        pdfs[fase] = await pdf(fase, opcoes[fase] || {});
        const tamanho = opcoes.bytesPdf?.[fase];
        if (tamanho) pdfs[fase] = Buffer.concat([pdfs[fase], Buffer.alloc(tamanho - pdfs[fase].length, ' ')]);
    }
    for (const fase of ['autuacao', 'penalidade']) {
        app.get(raiz(fase), (_req, res) => res.type('html').send(opcoes.raizHtml ?? `<title>Notificação de ${fase} - DER</title><div id="category-grid"><div class="content"><span>Notificação de ${fase}</span><h4><a href="${raiz(fase)}/100-2026">2026</a></h4></div></div>`));
        app.get(`${raiz(fase)}/100-2026`, (_req, res) => {
            if (opcoes.catalogoStatus) return res.status(opcoes.catalogoStatus).end();
            const links = selecionados.filter(edital => edital.fase === fase).map(edital => `<p><a href="${edital.url}">141 - Edital Notificações - DER - PE ${edital.data}</a></p>`).join('');
            res.type('html').send(opcoes.catalogoHtml ?? `<div class="item-page"><h2 itemprop="headline">2026</h2><small class="categories"><a href="${raiz(fase)}">Notificação de ${fase}</a></small><div itemprop="articleBody"><p>Confira os editais de notificação de 2026</p><a href="${raiz(fase)}">Notificação de ${fase}</a>${links}</div></div>`);
        });
    }
    app.get('/images/transito/:fase/2026/:arquivo', (req, res) => {
        downloads.push(req.path);
        anunciarDownload();
        res.once('close', anunciarFechamento);
        if (opcoes.pdfPendente) return;
        if (opcoes.redirect) return res.redirect(opcoes.redirect);
        res.type(opcoes.tipoPdf || 'pdf').send(pdfs[req.params.fase.replace('notificacao_de_', '')]);
    });
    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const anterior = process.env.DER_PE_EDITAIS_URL;
    process.env.DER_PE_EDITAIS_URL = `http://127.0.0.1:${servidor.address().port}/`;
    t.after(() => {
        if (anterior === undefined) delete process.env.DER_PE_EDITAIS_URL;
        else process.env.DER_PE_EDITAIS_URL = anterior;
        servidor.closeAllConnections();
        return new Promise(resolve => servidor.close(resolve));
    });
    return { downloads, primeiroDownload, conexaoFechada, consultar: (datas = periodo, entrada = placa) => coletor.editaisDerPE.consultar(entrada, ...datas) };
}

/** O vínculo completo vem de registros delimitados; uma publicação nunca comprova saldo ou vencimento. */
test('concilia autuação e penalidade do mesmo AIT, usando data da infração e valor nominal', async t => {
    const p = await portal(t);
    const resultado = await p.consultar(periodo, 'sdk-0a10');
    assert.equal(resultado.fonte, 'DER-PE-EDITAIS');
    assert.equal(resultado.quantidade, 1);
    assert.equal(resultado.totalAPagarConhecido, null);
    assert.deepEqual(resultado.ocorrencias, [{ dataHoraMulta: '2026-08-30', dataVencimento: null, descricao: 'Enquadramento: 7455-0 (Art. 218, Inc. I)', fonte: 'DER-PE-EDITAIS', identificador: 'QD4448813', linhaDigitavel: null, local: null, uf: 'PE', valor: 130.16, valorAPagar: null, orgaoAutuador: null }]);
    assert.ok(p.downloads.includes(caminho('penalidade', 142)));
});

test('recompõe registro cortado entre linhas e páginas sem misturar autos vizinhos', async t => {
    const p = await portal(t, {
        autuacao: { paginas: [[`${outro}; SDK0A10/MA, 30/08/2026,`], ['QD4448813, 7455 - 0(Art. 218, Inc. I).']] },
        penalidade: { paginas: [[`${registro}, R$`], ['1.304,16.']] },
    });
    const resultado = await p.consultar();
    assert.equal(resultado.quantidade, 1);
    assert.equal(resultado.ocorrencias[0].valor, 1304.16);
});

test('filtra somente pela publicação e não pela infração nem data de edição do artigo', async t => {
    const p = await portal(t);
    assert.equal((await p.consultar(['2026-08-30', '2026-08-30'])).quantidade, 0);
    assert.equal(p.downloads.length, 0);
});

test('aceita ausência no recorte validado e compara a placa exata', async t => {
    const p = await portal(t);
    assert.equal((await p.consultar(periodo, 'SDK0A11')).quantidade, 0);
});

test('deduplica registros idênticos e links repetidos', async t => {
    const p = await portal(t, { editais: [item('autuacao'), item('autuacao'), item('penalidade')], autuacao: { paginas: [[`${registro}; ${registro}.`]] } });
    assert.equal((await p.consultar()).quantidade, 1);
    assert.equal(p.downloads.length, 2);
});

for (const [nome, opcoes, codigo = 'INVALID_RESPONSE'] of [
    ['órgão diferente no PDF', { autuacao: { orgao: 'DEPARTAMENTO DE TRÂNSITO DE OUTRO ESTADO' } }],
    ['publicação do PDF diferente do catálogo', { autuacao: { publicacao: '18.11.2026' } }],
    ['data impossível no auto', { autuacao: { paginas: [[`${registro.replace('30/08/2026', '31/02/2026')}.`]] } }],
    ['infração posterior à publicação', { autuacao: { paginas: [[`${registro.replace('30/08/2026', '20/11/2026')}.`]] } }],
    ['valor não brasileiro', { penalidade: { paginas: [[`${registro}, R$ 130.16.`]] } }],
    ['penalidade sem valor', { penalidade: { paginas: [[`${registro}.`]] } }],
    ['registro vizinho incompleto', { autuacao: { paginas: [[`${registro}; OUT1234/PE, 29/08/2026.`]] } }],
    ['auto conflitante entre fases', { penalidade: { paginas: [[`${registro.replace('30/08/2026', '31/08/2026')}, R$ 130,16.`]] } }],
    ['UF veicular conflitante entre fases', { penalidade: { paginas: [[`${registro.replace('/MA,', '/AL,')}, R$ 130,16.`]] } }],
    ['PDF truncado sem assinatura final', { autuacao: { semAssinatura: true } }],
    ['PDF sem publicação', { autuacao: { semRodape: true } }],
    ['catálogo vazio sem estrutura', { catalogoHtml: '<html>Sem resultado</html>' }],
    ['catálogo sem data de um documento', { editais: [item('autuacao', { data: '' }), item('penalidade')] }],
    ['link de PDF externo', { editais: [item('autuacao', { url: 'https://example.invalid/arquivo.pdf' }), item('penalidade')] }],
    ['conteúdo HTML tratado como PDF', { tipoPdf: 'html' }],
    ['CAPTCHA no catálogo', { raizHtml: '<div class="g-recaptcha"></div>' }, 'CAPTCHA_REQUIRED'],
    ['autenticação no catálogo', { raizHtml: '<input type="password">' }, 'AUTH_REQUIRED'],
    ['catálogo indisponível', { catalogoStatus: 503 }, 'UNAVAILABLE'],
    ['redirecionamento do PDF', { redirect: 'https://example.invalid/arquivo.pdf' }, 'UNAVAILABLE'],
    ['mais de três PDFs no período', { editais: [1, 2, 3].map(n => item('autuacao', { url: caminho('autuacao', n) })).concat(item('penalidade')) }, 'LIMIT_EXCEEDED'],
]) {
    test(`não aceita ${nome} como consulta completa`, async t => {
        const p = await portal(t, opcoes);
        await assert.rejects(p.consultar(), erro => coletor.descreverErroEditaisDerPE(erro).code === `DER_PE_EDITAIS_${codigo}`);
        if (codigo === 'LIMIT_EXCEEDED') assert.equal(p.downloads.length, 0);
    });
}

test('rejeita período fora dos anos publicados sem consultar apenas um subconjunto', async t => {
    const p = await portal(t);
    await assert.rejects(p.consultar(['2025-12-31', '2026-11-19']), erro => coletor.descreverErroEditaisDerPE(erro).code === 'DER_PE_EDITAIS_OUT_OF_COVERAGE');
    assert.equal(p.downloads.length, 0);
});

test('valida placa e calendário antes da rede', async () => {
    await assert.rejects(coletor.editaisDerPE.consultar('SDK0A10', '2026-02-30', '2026-11-19'), erro => coletor.descreverErroEditaisDerPE(erro).code === 'DER_PE_EDITAIS_INVALID_INPUT');
});

test('interrompe PDF acima de 20 MiB sem devolver resultado parcial', async t => {
    const p = await portal(t, { bytesPdf: { autuacao: 20 * 1024 * 1024 + 1 } });
    await assert.rejects(p.consultar(), erro => coletor.descreverErroEditaisDerPE(erro).code === 'DER_PE_EDITAIS_LIMIT_EXCEEDED');
    assert.equal(p.downloads.length, 1);
});

test('aplica o teto agregado de 40 MiB aos três PDFs', async t => {
    const p = await portal(t, {
        editais: [item('autuacao'), item('autuacao', { url: caminho('autuacao', 192) }), item('penalidade')],
        bytesPdf: { autuacao: 20 * 1024 * 1024 },
    });
    await assert.rejects(p.consultar(), erro => coletor.descreverErroEditaisDerPE(erro).code === 'DER_PE_EDITAIS_LIMIT_EXCEEDED');
});

test('cancela o download pendente ao atingir 45 segundos e fecha a conexão', { timeout: 5000 }, async t => {
    const p = await portal(t, { pdfPendente: true });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const terminou = assert.rejects(p.consultar(), erro => coletor.descreverErroEditaisDerPE(erro).code === 'DER_PE_EDITAIS_TIMEOUT');
    await p.primeiroDownload;
    t.mock.timers.tick(45000);
    await terminou;
    await p.conexaoFechada;
    assert.equal(p.downloads.length, 1);
});
