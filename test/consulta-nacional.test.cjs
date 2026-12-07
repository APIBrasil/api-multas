const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, dirname } = require('node:path');
const express = require('express');
const routes = require('../dist/routes').default;

const veiculo = { placa: 'TST1C34', renavam: '00000000000', dataInicial: '2023-01-01', dataFinal: '2026-12-07' };
const token = 'token-teste-nacional';

async function abrirApi(t) {
    const app = express();
    app.use(express.json());
    app.use(routes);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origem = 'http://127.0.0.1:' + server.address().port;
    const armazenamento = await mkdtemp(join(tmpdir(), 'api-multas-nacional-'));
    const anterior = { TOKEN: process.env.TOKEN, PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL, PDF_STORAGE_DIR: process.env.PDF_STORAGE_DIR, CONSULTA_CACHE_DIR: process.env.CONSULTA_CACHE_DIR };
    Object.assign(process.env, { TOKEN: token, PUBLIC_BASE_URL: origem, PDF_STORAGE_DIR: armazenamento, CONSULTA_CACHE_DIR: join(armazenamento, 'consultas') });
    t.after(async () => {
        for (const [chave, valor] of Object.entries(anterior)) {
            if (valor === undefined) delete process.env[chave];
            else process.env[chave] = valor;
        }
        assert.equal(dirname(armazenamento), tmpdir());
        await rm(armazenamento, { recursive: true, force: true });
    });
    return async (body = veiculo, credencial = token, rota = '/multas/nacional') => {
        const resposta = await fetch(origem + rota, { method: 'POST', headers: { 'content-type': 'application/json', ...(credencial && { token: credencial }) }, body: JSON.stringify(body) });
        const dados = resposta.headers.get('content-type')?.includes('application/json') ? await resposta.json() : await resposta.text();
        return { status: resposta.status, headers: resposta.headers, dados };
    };
}

/** A nova rota deve exigir a mesma credencial da API antes de consultar qualquer portal. */
test('rota nacional autentica e valida placa e Renavam antes dos coletores', async t => {
    const consultar = await abrirApi(t);
    assert.equal((await consultar(veiculo, null)).status, 401);
    assert.equal((await consultar(veiculo, 'errado')).status, 401);
    assert.equal((await consultar({ placa: veiculo.placa })).status, 400);
    assert.equal((await consultar({ ...veiculo, renavam: 123456789 })).status, 400);
    assert.equal((await consultar({ ...veiculo, incluirPagas: 'sim' })).status, 400);
});

/** Uma resposta antiga de /multas não pode esconder as novas fontes da rota nacional. */
test('cache separa a consulta nacional da consulta pública existente', () => {
    const { chaveConsultaPublica } = require('../dist/utils/chaveConsultaPublica');
    const consulta = { ...veiculo, incluirPagas: false };
    assert.notEqual(chaveConsultaPublica(veiculo, consulta, 'nacional'), chaveConsultaPublica(veiculo, consulta));
});

const historica = { identificador: 'ES001234', fonte: 'DER-ES-EDITAIS', orgaoAutuador: '108200', descricao: 'Auto publicado', dataHoraMulta: '2023-05-13', dataVencimento: null, local: null, uf: 'ES', linhaDigitavel: null, valor: 195.23, valorAPagar: null };
const resumo = { fonte: 'DER-ES-EDITAIS', uf: 'ES', tipo: 'edital_historico', cobertura: 'Notificações publicadas pelo DER-ES', url: 'https://servicos.der.es.gov.br/notificacoesTransito.aspx', status: 'consultada', quantidade: 1, totalAPagarConhecido: null };

function prepararFontes(t, alternativa = {}) {
    const mock = (arquivo, objeto, metodo, resposta) => t.mock.method(require('../dist/' + arquivo)[objeto], metodo, async () => {
        if (resposta instanceof Error) throw resposta;
        return resposta;
    }).mock;
    const detran = mock('controllers/MGController', 'mg', 'scrap', { ...veiculo, multas: [] });
    mock('controllers/DERMGController', 'derMg', 'scrap', { ...veiculo, autos: [] });
    mock('controllers/DiarioMGController', 'diarioMg', 'scrap', { publicacoes: [] });
    for (const [arquivo, objeto] of [['utils/diarioUberlandia', 'diarioUberlandia'], ['utils/diarioMunicipalAMM', 'diarioMunicipalAMM'], ['utils/acervoUberlandia', 'acervoUberlandia'], ['utils/editaisSantos', 'editaisSantos']]) mock(arquivo, objeto, 'consultar', []);
    mock('utils/editaisDerMG', 'editaisDerMG', 'consultar', { ocorrencias: [] });
    mock('utils/multasDetranCE', 'multasDetranCE', 'consultar', new Error('CE indisponível no teste'));
    mock('utils/consultaSefMG', 'sefMG', 'consultar', new Error('Fiscal indisponível no teste'));
    const novas = mock('utils/consultaFontesNacionais', 'fontesNacionais', 'consultar', {
        ocorrencias: [historica, { ...historica }], resultadosPorFonte: [resumo], fontesConsultadas: ['DER-ES-EDITAIS'], falhas: [], ...alternativa,
    });
    return { detran, novas };
}

/** Edital comprova a ocorrência, mas nunca transforma valor nominal em cobrança atual. */
test('rota nacional usa alternativas sem abrir Gov.br e conserva saldo histórico desconhecido', async t => {
    const chamadas = prepararFontes(t);
    const consultar = await abrirApi(t);
    const resposta = await consultar();
    assert.equal(resposta.status, 200);
    assert.equal(chamadas.detran.callCount(), 0);
    assert.equal(chamadas.novas.callCount(), 1);
    assert.equal(resposta.dados.consulta.perfil, 'nacional');
    assert.equal(resposta.dados.consulta.coberturaNacionalCompleta, false);
    assert.ok(!resposta.dados.consulta.fontesConsultadas.includes('DETRAN-MG'));
    assert.deepEqual(resposta.dados.consulta.fontesNaoConsultadas, [{ fonte: 'DETRAN-MG', motivo: 'GOV_BR_REQUIRED' }]);
    assert.equal(resposta.dados.data.debitosMultas.quantidade, 1);
    assert.equal(resposta.dados.data.debitosMultas.totalDebito, null);
    assert.equal(resposta.dados.data.debitosMultas.totalDebitoConhecido, null);
    assert.equal(resposta.dados.data.debitosMultas.ocorrencia[0].valor, 195.23);
    assert.deepEqual(resposta.dados.consulta.resultadosPorFonte, [resumo]);
    const pdf = await fetch(resposta.dados.data.pdf);
    assert.equal(pdf.status, 200);
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const documento = getDocument({ data: new Uint8Array(await pdf.arrayBuffer()), isEvalSupported: false, useSystemFonts: true });
    try {
        const conteudo = await documento.promise;
        let texto = '';
        for (let numero = 1; numero <= conteudo.numPages; numero++) texto += (await (await conteudo.getPage(numero)).getTextContent()).items.map(item => item.str || '').join(' ');
        assert.match(texto, /ES001234/);
        assert.match(texto, /DER-ES-EDITAIS/);
    } finally { await documento.destroy(); }
});

/** Repetições reaproveitam a coleta nacional sem receber o snapshot da rota antiga. */
test('rota nacional faz replay de 24h isolado e compartilha consultas simultâneas', async t => {
    const chamadas = prepararFontes(t);
    const consultar = await abrirApi(t);
    const antiga = await consultar(veiculo, token, '/multas');
    assert.equal(antiga.status, 200);
    assert.equal(antiga.dados.data.debitosMultas.quantidade, 0);
    assert.equal(chamadas.novas.callCount(), 0);
    const respostas = await Promise.all(Array.from({ length: 5 }, () => consultar()));
    assert.ok(respostas.every(item => item.status === 200));
    assert.equal(chamadas.novas.callCount(), 1);
    assert.equal(chamadas.detran.callCount(), 1);
    assert.equal(respostas.filter(item => item.headers.get('x-consulta-cache') === 'MISS').length, 1);
    const replay = await consultar({ ...veiculo, placa: 'tst-1c34', renavam: '000000000' });
    assert.equal(replay.headers.get('x-consulta-cache'), 'HIT');
    assert.deepEqual(replay.dados, respostas[0].dados);
    assert.notEqual(replay.dados.data.pdf, antiga.dados.data.pdf);
    assert.equal(Date.parse(replay.headers.get('x-consulta-cache-expira-em')) - Date.parse(replay.headers.get('x-consulta-cache-criado-em')), 86400000);
    assert.equal((await consultar(veiculo, null)).status, 401);
});

/** Nada consta de um órgão e editais vazios não provam quitação nacional. */
test('fontes nacionais vazias mantêm quantidade desconhecida e resposta inconclusiva fora do cache', async t => {
    const chamadas = prepararFontes(t, { ocorrencias: [], resultadosPorFonte: [{ ...resumo, quantidade: 0 }] });
    const consultar = await abrirApi(t);
    for (let i = 0; i < 2; i++) {
        const resposta = await consultar();
        assert.equal(resposta.status, 502);
        assert.equal(resposta.dados.data.debitosMultas.quantidade, null);
        assert.equal(resposta.dados.data.debitosMultas.totalDebitoConhecido, null);
        assert.equal(resposta.dados.consulta.codigo, 'CONSULTA_INCONCLUSIVA');
        assert.equal(resposta.dados.consulta.resultadosPorFonte[0].quantidade, 0);
        assert.equal(resposta.headers.get('x-consulta-cache'), 'BYPASS');
    }
    assert.equal(chamadas.novas.callCount(), 2);
    assert.equal(chamadas.detran.callCount(), 0);
});

/** A falha de uma fonte deve aparecer sem descartar os autos obtidos nas demais. */
test('rota nacional conserva resultado parcial e diagnóstico de fonte indisponível', async t => {
    prepararFontes(t, { falhas: ['SIT_BA_UNAVAILABLE'], fontesConsultadas: ['DER-ES-EDITAIS', 'SIT-BA'], resultadosPorFonte: [resumo, { fonte: 'SIT-BA', status: 'indisponivel', quantidade: null, totalAPagarConhecido: null, codigo: 'SIT_BA_UNAVAILABLE' }] });
    const consultar = await abrirApi(t);
    const resposta = await consultar();
    assert.equal(resposta.status, 200);
    assert.equal(resposta.dados.data.debitosMultas.quantidade, 1);
    assert.ok(resposta.dados.consulta.fontesIndisponiveis.includes('SIT_BA_UNAVAILABLE'));
    assert.ok(resposta.dados.consulta.fontesConsultadas.includes('SIT-BA'));
    assert.equal(resposta.dados.consulta.resultadosPorFonte[1].status, 'indisponivel');
});
