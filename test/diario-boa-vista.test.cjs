const { strict: assert } = require('node:assert');
const { EventEmitter, once } = require('node:events');
const { setTimeout: aguardar } = require('node:timers/promises');
const workerThreads = require('node:worker_threads');
const { test } = require('node:test');
const express = require('express');
const PDFDocument = require('pdfkit');
const coletor = require('../dist/utils/diarioBoaVista');

const placa = 'ABC1D23';
const intervalo = ['2025-01-01', '2025-12-31'];
const caminhoPdf = '/storage/100/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf';
const cabecalho = [
    'PREFEITURA MUNICIPAL DE BOA VISTA',
    'SECRETARIA MUNICIPAL DE SEGURANÇA URBANA E TRÂNSITO',
    'EDITAL DE NOTIFICAÇÃO DE AUTUAÇÃO POR INFRAÇÃO DE TRÂNSITO N.º 001/2025',
    'Trânsito do(a) PREFEITURA MUNICIPAL DE BOA VISTA - RR, com fulcro no artigo 281 e 282',
    'NÚMERO DE ORDEM PLACA NÚMERO DO AUTO DATA DE COMETIMENTO INFRAÇÃO (CÓDIGO - DESDOBRAMENTO)',
];
const registro = '2 ABC1D23 R000000002 15/02/2025 7455 - 0';
const edicao = (overrides = {}) => ({ id_str: '10', edicao: '7000', data: 'segunda-feira, 10 de março de 2025', highlighted: [{ text: '<mark>abc1d23</mark> trecho truncado', total: 1 }], media: { url: caminhoPdf, mime: 'application/pdf' }, ...overrides });

async function pdf(paginas) {
    const documento = new PDFDocument({ size: 'A4', margin: 20 });
    const partes = [];
    documento.on('data', parte => partes.push(parte));
    const fim = once(documento, 'end');
    paginas.forEach((linhas, indice) => {
        if (indice) documento.addPage();
        documento.fontSize(7);
        ['DIÁRIO OFICIAL DO MUNICÍPIO DE BOA VISTA - Nº 7000 10 de Março de 2025', String(indice + 1), ...linhas]
            .forEach((linha, numero) => documento.text(linha, 25, 25 + numero * 12, { lineBreak: false }));
    });
    documento.end();
    await fim;
    return Buffer.concat(partes);
}

async function portal(t, opcoes = {}) {
    const app = express();
    const consultas = [];
    const downloads = [];
    const arquivo = opcoes.arquivo || await pdf(opcoes.paginas || [[...cabecalho, '1 OUT1234 R000000001 14/02/2025 7455 - 0'], [registro]]);
    let base;
    app.get('/api/v1/diarios', (req, res) => {
        consultas.push({ ...req.query });
        if (opcoes.redirect) return res.redirect(opcoes.redirect);
        const pagina = Number(req.query.page);
        const itens = opcoes.itens || [edicao()];
        const quantidade = opcoes.total ?? itens.length;
        const porPagina = opcoes.porPagina || 12;
        const paginas = Math.max(1, Math.ceil(quantidade / porPagina));
        const dados = itens.slice((pagina - 1) * porPagina, pagina * porPagina);
        const link = numero => `${base}api/v1/diarios?page=${numero}`;
        const resultado = { data: dados, links: { first: link(1), last: link(paginas), prev: pagina > 1 ? link(pagina - 1) : null, next: pagina < paginas ? link(pagina + 1) : null }, meta: { current_page: pagina, from: dados.length ? (pagina - 1) * porPagina + 1 : null, last_page: paginas, path: `${base}api/v1/diarios`, per_page: porPagina, to: dados.length ? (pagina - 1) * porPagina + dados.length : null, total: quantidade } };
        res.status(opcoes.status || 200).type(opcoes.tipo || 'json').send(opcoes.resposta?.(resultado) || resultado);
    });
    app.get('/storage/:id/:arquivo', (req, res) => {
        downloads.push(req.path);
        if (opcoes.pdfRedirect) return res.redirect(opcoes.pdfRedirect);
        res.type(opcoes.tipoPdf || 'pdf').send(arquivo);
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}/`;
    const anterior = process.env.DIARIO_BOA_VISTA_URL;
    process.env.DIARIO_BOA_VISTA_URL = base;
    t.after(() => {
        if (anterior === undefined) delete process.env.DIARIO_BOA_VISTA_URL;
        else process.env.DIARIO_BOA_VISTA_URL = anterior;
        server.closeAllConnections();
        return new Promise(resolve => server.close(resolve));
    });
    return { consultas, downloads, consultar: (datas = intervalo) => coletor.diarioBoaVista.consultar('abc1d23', ...datas), descrever: coletor.descreverErroDiarioBoaVista };
}

/** HTTP/PDF sintéticos no limite externo guardam a associação por linha e impedem transformar publicação em dívida. */
test('confirma placa e AIT no PDF completo, incluindo continuação de tabela em outra página', async t => {
    const p = await portal(t);
    const resultado = await p.consultar();
    assert.deepEqual(resultado, { fonte: 'DOM-BOA-VISTA', quantidade: 1, totalAPagarConhecido: null, ocorrencias: [{
        dataHoraMulta: '2025-02-15', dataVencimento: null, descricao: 'Autuação por edital. Enquadramento: 7455-0',
        fonte: 'DOM-BOA-VISTA', identificador: 'R000000002', linhaDigitavel: null, local: null, uf: 'RR',
        valor: null, valorAPagar: null, orgaoAutuador: 'PREFEITURA MUNICIPAL DE BOA VISTA - RR',
    }] });
    assert.deepEqual(p.consultas, [{ page: '1', q: placa }]);
    assert.deepEqual(p.downloads, [caminhoPdf]);
});

test('aceita numeração de ordem descontínua publicada sem alterar a associação das colunas', async t => {
    const p = await portal(t, { paginas: [[...cabecalho, '5598 OUT1234 R000000001 14/02/2025 7455 - 0', registro.replace(/^2 /, '5999 ')]] });
    assert.equal((await p.consultar()).ocorrencias[0].identificador, 'R000000002');
});

test('reconstrói cada página preservando q mesmo quando os links da API omitem a placa', async t => {
    const p = await portal(t, { porPagina: 1, itens: [
        edicao({ edicao: '6000', data: 'segunda-feira, 10 de março de 2014', media: { url: '/storage/101/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.pdf', mime: 'application/pdf' } }),
        edicao(),
    ] });
    assert.equal((await p.consultar()).quantidade, 1);
    assert.deepEqual(p.consultas, [{ page: '1', q: placa }, { page: '2', q: placa }]);
    assert.deepEqual(p.downloads, [caminhoPdf]);
});

test('zero publicações exige vazio e paginação completos e preserva saldo desconhecido', async t => {
    const p = await portal(t, { itens: [], total: 0 });
    assert.deepEqual(await p.consultar(), { fonte: 'DOM-BOA-VISTA', quantidade: 0, ocorrencias: [], totalAPagarConhecido: null });
    assert.equal(p.downloads.length, 0);
});

test('filtra por data de publicação sem baixar PDFs fora do período', async t => {
    const p = await portal(t);
    assert.equal((await p.consultar(['2026-01-01', '2026-12-31'])).quantidade, 0);
    assert.equal(p.downloads.length, 0);
});

test('deduplica AIT do mesmo órgão sem somar dívida de publicações repetidas', async t => {
    const p = await portal(t, { paginas: [[...cabecalho, registro, registro.replace(/^2 /, '3 ')]] });
    assert.equal((await p.consultar()).quantidade, 1);
});

for (const [nome, opcoes, codigo = 'INVALID_RESPONSE'] of [
    ['vazio com total positivo', { itens: [], total: 1 }],
    ['vazio sem metadados', { itens: [], resposta: r => ({ data: r.data }) }],
    ['contagem total muda entre páginas', { porPagina: 1, itens: [edicao({ edicao: '6000', data: 'segunda-feira, 10 de março de 2014' }), edicao()], resposta: r => r.meta.current_page === 2 ? { ...r, meta: { ...r.meta, total: 3 } } : r }],
    ['página atual divergente', { resposta: r => ({ ...r, meta: { ...r.meta, current_page: 2 } }) }],
    ['next ausente antes da última página', { total: 13, resposta: r => ({ ...r, links: { ...r.links, next: null } }) }],
    ['link externo', { resposta: r => ({ ...r, links: { ...r.links, first: 'https://example.invalid/api/v1/diarios?page=1' } }) }],
    ['path do metadado divergente', { resposta: r => ({ ...r, meta: { ...r.meta, path: 'http://localhost/admin' } }) }],
    ['resultado de outra placa', { itens: [edicao({ highlighted: [{ text: '<mark>OUT1234</mark>', total: 1 }] })] }],
    ['highlight menciona placa, PDF não', { paginas: [[...cabecalho, '1 OUT1234 R000000001 14/02/2025 7455 - 0']] }],
    ['linha incompleta', { paginas: [[...cabecalho, '1 ABC1D23 R000000002 15/02/2025']] }],
    ['data impossível', { paginas: [[...cabecalho, registro.replace('15/02/2025', '31/02/2025')]] }],
    ['infração posterior à publicação', { paginas: [[...cabecalho, registro.replace('15/02/2025', '15/04/2025')]] }],
    ['AIT conflitante', { paginas: [[...cabecalho, registro, registro.replace('15/02/2025', '16/02/2025')]] }],
    ['layout de penalidade não implementado', { paginas: [[...cabecalho.map(x => x.replaceAll('AUTUAÇÃO', 'PENALIDADE')), registro]] }],
    ['colunas em outra ordem', { paginas: [[...cabecalho.map(x => x.replace('PLACA NÚMERO DO AUTO', 'NÚMERO DO AUTO PLACA')), registro]] }],
    ['outro órgão no edital', { paginas: [[...cabecalho.map(x => x.replace('Trânsito do(a) PREFEITURA MUNICIPAL DE BOA VISTA - RR', 'Trânsito do(a) OUTRO MUNICÍPIO')), registro]] }],
    ['menção em seção posterior desconhecida', { paginas: [[...cabecalho, registro, 'DECISÃO ADMINISTRATIVA', registro]] }],
    ['edição do PDF diferente do índice', { itens: [edicao({ edicao: '7001' })] }],
    ['data de publicação diferente do PDF', { itens: [edicao({ data: 'terça-feira, 11 de março de 2025' })] }],
    ['PDF externo', { itens: [edicao({ media: { url: 'https://example.invalid/arquivo.pdf', mime: 'application/pdf' } })] }],
    ['PDF fora de storage', { itens: [edicao({ media: { url: '/private/arquivo.pdf', mime: 'application/pdf' } })] }],
    ['tipo MIME de PDF inesperado', { tipoPdf: 'html' }],
    ['JSON entregue como HTML', { tipo: 'html' }],
    ['redirect na busca', { redirect: 'https://example.invalid/' }, 'UNAVAILABLE'],
    ['redirect no PDF', { pdfRedirect: 'https://example.invalid/' }, 'UNAVAILABLE'],
    ['quantidade excede limite de paginação', { total: 241 }, 'LIMIT_EXCEEDED'],
    ['mais de três PDFs no período', { itens: [1, 2, 3, 4].map(n => edicao({ edicao: String(7000 + n), media: { url: `/storage/${n}/${String(n).repeat(32)}.pdf`, mime: 'application/pdf' } })) }, 'LIMIT_EXCEEDED'],
    ['JSON maior que dois MiB', { resposta: r => ({ ...r, preenchimento: 'x'.repeat(2 * 1024 * 1024) }) }, 'LIMIT_EXCEEDED'],
    ['PDF maior que vinte MiB', { arquivo: Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(20 * 1024 * 1024)]) }, 'LIMIT_EXCEEDED'],
]) {
    test(`rejeita ${nome} sem retornar lista vazia`, async t => {
        const p = await portal(t, opcoes);
        await assert.rejects(p.consultar(), erro => p.descrever(erro).code === `DOM_BOA_VISTA_${codigo}`);
    });
}

for (const [nome, entrada, inicio, fim] of [
    ['placa inválida', 'ABC123', ...intervalo],
    ['período impossível', placa, '2025-02-30', '2025-12-31'],
    ['período invertido', placa, '2025-12-31', '2025-01-01'],
]) {
    test(`rejeita ${nome} antes de acessar a fonte`, async t => {
        const p = await portal(t);
        await assert.rejects(coletor.diarioBoaVista.consultar(entrada, inicio, fim), erro => p.descrever(erro).code === 'DOM_BOA_VISTA_INVALID_INPUT');
        assert.equal(p.consultas.length, 0);
    });
}

test('recusa origem externa configurada antes de enviar a placa', async t => {
    const p = await portal(t);
    process.env.DIARIO_BOA_VISTA_URL = 'https://example.invalid/';
    await assert.rejects(p.consultar(), erro => p.descrever(erro).code === 'DOM_BOA_VISTA_INVALID_RESPONSE');
    assert.equal(p.consultas.length, 0);
});

/** O prazo inclui a fila, mas a vaga de PDF só fica livre após o worker realmente encerrar. */
test('encerra consultas expiradas na fila e conserva as duas vagas até terminar os workers', { timeout: 5000 }, async t => {
    const p = await portal(t);
    const controles = [];
    const workers = [];
    const consultas = [];
    let encerrando = false;
    t.mock.method(AbortSignal, 'timeout', prazo => {
        assert.equal(prazo, 45000);
        const controle = new AbortController();
        controles.push(controle);
        return controle.signal;
    });
    t.mock.method(workerThreads, 'Worker', class extends EventEmitter {
        constructor() {
            super();
            this.encerrado = new Promise(resolve => { this.finalizar = resolve; });
            this.terminate = () => {
                if (encerrando) this.finalizar(0);
                return this.encerrado;
            };
            workers.push(this);
        }
    });
    const iniciar = () => {
        const consulta = p.consultar().then(() => 'SUCESSO', erro => p.descrever(erro).code);
        consultas.push(consulta);
        return consulta;
    };
    const esperar = async condicao => {
        for (let n = 0; n < 200 && !condicao(); n++) await aguardar(5);
        assert.ok(condicao(), 'A consulta não alcançou a etapa esperada.');
    };
    const noPrazo = consulta => Promise.race([consulta, aguardar(100, 'AINDA_AGUARDANDO')]);
    try {
        iniciar(); iniciar();
        const terceira = iniciar();
        await esperar(() => workers.length === 2 && p.consultas.length === 3);
        assert.equal(p.downloads.length, 2);
        controles[2].abort();
        assert.equal(await noPrazo(terceira), 'DOM_BOA_VISTA_TIMEOUT');

        controles[0].abort(); controles[1].abort();
        assert.deepEqual(await Promise.all(consultas.slice(0, 2).map(noPrazo)), ['DOM_BOA_VISTA_TIMEOUT', 'DOM_BOA_VISTA_TIMEOUT']);
        const quarta = iniciar();
        await esperar(() => p.consultas.length === 4);
        await aguardar(30);
        assert.equal(p.downloads.length, 2, 'Encerrar a resposta não pode liberar a vaga antes do worker.');
        assert.equal(workers.length, 2);

        workers[0].finalizar(0);
        await esperar(() => workers.length === 3);
        assert.equal(p.downloads.length, 3, 'A consulta expirada na fila não deve iniciar um download.');
        controles[3].abort();
        assert.equal(await noPrazo(quarta), 'DOM_BOA_VISTA_TIMEOUT');
    } finally {
        encerrando = true;
        controles.forEach(controle => controle.abort());
        workers.forEach(worker => worker.finalizar(0));
        await Promise.all(consultas);
    }
});
