const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { setTimeout: aguardar } = require('node:timers/promises');
const { mkdtemp, rm, unlink } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, dirname } = require('node:path');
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
const { editaisSantos } = require('../dist/utils/editaisSantos');
const { sefMG } = require('../dist/utils/consultaSefMG');
const { multasDetranCE } = require('../dist/utils/multasDetranCE');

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

async function lerRelatorio(uri) {
    assert.ok(/^https?:\/\/.+\/relatorios\/[a-f0-9]{48}\.pdf$/.test(uri), 'data.pdf deve ser uma URL HTTP para o relatório');
    const resposta = await fetch(uri);
    assert.equal(resposta.status, 200, 'o link deve abrir sem header de autenticação');
    assert.equal(resposta.headers.get('content-type'), 'application/pdf');
    assert.match(resposta.headers.get('content-disposition'), /^inline;/);
    assert.equal(resposta.headers.get('cache-control'), 'private, no-store');
    const buffer = Buffer.from(await resposta.arrayBuffer());
    assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const carregamento = getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: true });
    const documento = await carregamento.promise;
    try {
        let texto = '';
        for (let pagina = 1; pagina <= documento.numPages; pagina++) {
            const conteudo = await (await documento.getPage(pagina)).getTextContent();
            texto += conteudo.items.map(item => item.str ?? '').join(' ') + '\n';
        }
        return { texto, paginas: documento.numPages };
    } finally {
        await carregamento.destroy();
    }
}

async function abrirApi(t, respostas = resultados, configurarPortal) {
    const chamadas = {};
    chamadas.ce = t.mock.method(multasDetranCE, 'consultar', async (...args) => {
        if (!respostas.ce || respostas.ce instanceof Error) throw respostas.ce ?? new Error('DETRAN-CE indisponível no teste');
        return typeof respostas.ce === 'function' ? respostas.ce(...args) : respostas.ce;
    }).mock;
    chamadas.santos = t.mock.method(editaisSantos, 'consultar', async (...args) => {
        const resposta = respostas.santos ?? [];
        if (resposta instanceof Error) throw resposta;
        return typeof resposta === 'function' ? resposta(...args) : resposta;
    }).mock;
    const consultasFiscais = t.mock.method(sefMG, 'consultar', async () => {
        if (!respostas.sef || respostas.sef instanceof Error) throw respostas.sef ?? new Error('Fazenda indisponível no teste');
        return respostas.sef;
    }).mock;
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
    const armazenamento = await mkdtemp(join(tmpdir(), 'api-multas-pdf-http-'));
    const envAnterior = { PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL, PDF_STORAGE_DIR: process.env.PDF_STORAGE_DIR, CONSULTA_CACHE_DIR: process.env.CONSULTA_CACHE_DIR };
    process.env.PUBLIC_BASE_URL = origem;
    process.env.PDF_STORAGE_DIR = armazenamento;
    process.env.CONSULTA_CACHE_DIR = join(armazenamento, 'consultas');
    t.after(async () => {
        for (const [chave, valor] of Object.entries(envAnterior)) {
            if (valor === undefined) delete process.env[chave];
            else process.env[chave] = valor;
        }
        assert.equal(dirname(armazenamento), tmpdir());
        await rm(armazenamento, { recursive: true, force: true });
    });
    if (configurarPortal) process.env.MG_URL = origem + '/portal-estadual';
    async function consultar(body, credencial = token, endereco = '/multas/mg') {
        const resposta = await fetch(origem + endereco, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...(credencial !== null && { token: credencial }) },
            body: JSON.stringify(body),
        });
        const dados = resposta.headers.get('content-type')?.includes('application/json') ? await resposta.json() : await resposta.text();
        if (endereco === '/multas/mg' && (!body.fonte || body.fonte === 'todas') && [200, 502].includes(resposta.status)) {
            assert.deepEqual(Object.keys(dados).sort(), ['data', 'homolog']);
            assert.equal(dados.homolog, false);
            assert.deepEqual(Object.keys(dados.data).sort(), [
                'dadosDoVeiculo', 'debitosDPVAT', 'debitosIPVA', 'debitosLicenciamento', 'debitosMultas',
                'outrosDebitos', 'pdf', 'restricoes',
            ]);
        }
        return { status: resposta.status, dados, headers: resposta.headers };
    }
    const consultarPublica = (body, credencial = token) => consultar(body, credencial, '/multas');
    return { consultar, consultarPublica, chamadas, consultasDeSituacao, consultasFiscais };
}

/** Repetir a consulta não pode abrir coletores nem gerar outro relatório enquanto o snapshot é válido. */
test('consulta pública repete o corpo e o PDF da mesma placa normalizada sem novas coletas', async t => {
    const api = await abrirApi(t);
    const primeira = await api.consultarPublica({ placa: 'tst-1c34', renavam: '000000000', ...periodo });
    const segunda = await api.consultarPublica({ ...veiculo, ...periodo, fonte: 'todas', incluirPagas: false });
    assert.equal(primeira.status, 200);
    assert.equal(segunda.status, 200);
    assert.equal(primeira.headers.get('x-consulta-cache'), 'MISS');
    assert.equal(segunda.headers.get('x-consulta-cache'), 'HIT');
    assert.equal(segunda.headers.get('cache-control'), 'private, no-store');
    assert.match(segunda.headers.get('access-control-expose-headers'), /X-Consulta-Cache/);
    assert.deepEqual(segunda.dados, primeira.dados);
    assert.equal(segunda.headers.get('x-consulta-cache-expira-em'), primeira.headers.get('x-consulta-cache-expira-em'));
    assert.equal(Date.parse(primeira.headers.get('x-consulta-cache-expira-em')) - Date.parse(primeira.headers.get('x-consulta-cache-criado-em')), 86400000);
    assert.equal(api.chamadas.der.callCount(), 1);
    assert.equal(api.chamadas.diario.callCount(), 1);
    assert.equal(api.consultasFiscais.callCount(), 1);
    await lerRelatorio(segunda.dados.data.pdf);
});

/** Uma rajada do mesmo veículo deve pagar o custo de coleta e publicação uma única vez. */
test('consultas públicas simultâneas compartilham a coleta e a mesma URL de PDF', async t => {
    const api = await abrirApi(t, { ...resultados, der: async () => { await aguardar(80); return resultados.der; } });
    const respostas = await Promise.all(Array.from({ length: 8 }, () => api.consultarPublica({ ...veiculo, ...periodo })));
    assert.ok(respostas.every(resposta => resposta.status === 200));
    assert.equal(api.chamadas.der.callCount(), 1);
    assert.equal(api.consultasFiscais.callCount(), 1);
    assert.equal(respostas.filter(resposta => resposta.headers.get('x-consulta-cache') === 'MISS').length, 1);
    assert.ok(respostas.every(resposta => ['MISS', 'HIT', 'COALESCED'].includes(resposta.headers.get('x-consulta-cache'))));
    for (const resposta of respostas) assert.deepEqual(resposta.dados, respostas[0].dados);
});

/** Um cache aquecido nunca autoriza quem não autenticou nem corrige entrada inválida. */
test('cache da consulta pública respeita autenticação e validação em cada chamada', async t => {
    const api = await abrirApi(t);
    await api.consultarPublica(veiculo);
    assert.equal((await api.consultarPublica(veiculo, null)).status, 401);
    assert.equal((await api.consultarPublica(veiculo, 'errado')).status, 401);
    assert.equal((await api.consultarPublica({ ...veiculo, incluirPagas: 'sim' })).status, 400);
    assert.equal((await api.consultarPublica({ placa: veiculo.placa })).status, 400);
    assert.equal((await api.consultarPublica(veiculo)).headers.get('x-consulta-cache'), 'HIT');
    assert.equal(api.chamadas.der.callCount(), 1);
});

/** Uma falha passageira não pode congelar o resultado inconclusivo por um dia. */
test('consulta pública inconclusiva não entra no cache e a recuperação passa a ser reutilizada', async t => {
    const respostas = { der: new Error(), detran: new Error(), diario: new Error(), santos: new Error() };
    const api = await abrirApi(t, respostas);
    for (let i = 0; i < 2; i++) {
        const falha = await api.consultarPublica(veiculo);
        assert.equal(falha.status, 502);
        assert.equal(falha.headers.get('x-consulta-cache'), 'BYPASS');
    }
    respostas.der = resultados.der;
    const recuperada = await api.consultarPublica(veiculo);
    assert.equal(recuperada.status, 200);
    const replay = await api.consultarPublica(veiculo);
    assert.equal(replay.headers.get('x-consulta-cache'), 'HIT');
    assert.deepEqual(replay.dados, recuperada.dados);
    assert.equal(api.chamadas.der.callCount(), 3);
});

/** O replay não pode misturar Renavams, períodos ou a decisão de incluir autos pagos. */
test('consulta pública mantém caches distintos por Renavam e opções que alteram o resultado', async t => {
    const api = await abrirApi(t);
    const entradas = [
        { ...veiculo, ...periodo },
        { ...veiculo, ...periodo, renavam: '00000000001' },
        { ...veiculo, ...periodo, incluirPagas: true },
        { ...veiculo, ...periodo, dataFinal: '2024-07-31' },
        { ...veiculo, anoFabricacao: 2020 },
        { ...veiculo, anoFabricacao: 2021 },
    ];
    for (const entrada of entradas) {
        assert.equal((await api.consultarPublica(entrada)).headers.get('x-consulta-cache'), 'MISS');
        assert.equal((await api.consultarPublica(entrada)).headers.get('x-consulta-cache'), 'HIT');
    }
    assert.equal(api.chamadas.der.callCount(), 6);
});

/** Um PDF removido ou vencido precisa de nova coleta, em vez de devolver um link inválido no replay. */
test('consulta pública renova resultado quando o PDF salvo deixa de existir', async t => {
    const api = await abrirApi(t);
    const primeira = await api.consultarPublica(veiculo);
    const id = new URL(primeira.dados.data.pdf).pathname.split('/').pop();
    await unlink(join(process.env.PDF_STORAGE_DIR, id));
    const segunda = await api.consultarPublica(veiculo);
    assert.equal(segunda.status, 200);
    assert.equal(segunda.headers.get('x-consulta-cache'), 'MISS');
    assert.notEqual(segunda.dados.data.pdf, primeira.dados.data.pdf);
    assert.equal(api.chamadas.der.callCount(), 2);
});

for (const rota of ['consultarPublica', 'consultar']) {
    for (const inconclusiva of [false, true]) {
        /** O arquivo retornado precisa pertencer à consulta, inclusive quando as fontes não trazem dados. */
        test(`PDF retornado por ${rota} representa a consulta ${inconclusiva ? 'inconclusiva' : 'com ocorrências'}`, async t => {
            const respostas = inconclusiva
                ? { der: new Error(), detran: new Error(), diario: new Error(), santos: new Error() }
                : resultados;
            const api = await abrirApi(t, respostas);
            const { status, dados } = await api[rota]({ ...veiculo, ...periodo });
            assert.equal(status, inconclusiva ? 502 : 200);
            assert.equal(typeof dados.data.pdf, 'string', 'a consulta deve trazer o PDF, não null');
            const { texto, paginas } = await lerRelatorio(dados.data.pdf);
            assert.ok(paginas >= 2, 'capa e conteúdo devem estar separados');
            assert.ok(texto.includes('TST1C34'));
            assert.ok(texto.includes('00000000000'));
            if (!inconclusiva) assert.ok(texto.includes('DER000123'), 'não pode perder o AIT retornado no JSON');
            else assert.match(texto, /inconclusiv/i);
            assert.equal(dados.data.dadosDoVeiculo.totalDebito, null);
            assert.equal(dados.data.restricoes, null);
        });
    }
}

/** Entrada inválida ou token ausente não deve consumir geração de documento nem devolver um arquivo. */
test('autenticação e validação impedem a geração de PDF', async t => {
    const { consultarPublica } = await abrirApi(t);
    const gerador = t.mock.method(require('../dist/utils/relatorioConsultaPdf'), 'gerarRelatorioPdf', async () => {
        throw new Error('a validação deveria impedir a geração');
    });
    const semToken = await consultarPublica(veiculo, null);
    const semRenavam = await consultarPublica({ placa: veiculo.placa });
    const numerico = await consultarPublica({ placa: veiculo.placa, renavam: 123456789 });
    assert.deepEqual([semToken.status, semRenavam.status, numerico.status], [401, 400, 400]);
    for (const resposta of [semToken, semRenavam, numerico]) assert.equal(resposta.dados.data?.pdf, undefined);
    assert.equal(gerador.mock.callCount(), 0);
});

for (const rota of ['generica', 'mg']) {
  for (const etapa of ['geração', 'armazenamento']) {
    /** Rejeição do gerador não pode deixar o cliente sem resposta nem parecer falha de portal. */
    test(`falha de ${etapa} do PDF responde 500 na rota ${rota}`, async t => {
        await abrirApi(t);
        const relatorio = etapa === 'geração' ? require('../dist/utils/relatorioConsultaPdf') : require('../dist/utils/armazenamentoRelatoriosPdf');
        const metodo = etapa === 'geração' ? 'gerarRelatorioPdf' : 'publicarRelatorioPdf';
        t.mock.method(relatorio, metodo, async () => { throw new Error('falha interna de teste'); });
        const resposta = {
            statusCode: 200,
            set() { return this; },
            status(codigo) { this.statusCode = codigo; return this; },
            json(body) { this.body = body; return this; },
        };
        const req = { body: { ...veiculo, ...periodo } };
        const executar = rota === 'generica'
            ? () => require('../dist/controllers/ConsultaController').consulta.index(req, resposta)
            : () => require('../dist/controllers/consultaConjuntaMG').consultarMultasMG(req, resposta, mg.scrap, require('../dist/controllers/MGController').descreverErroDetranMG);
        await assert.doesNotReject(executar, 'o controller precisa encerrar a requisição quando o PDF falha');
        assert.equal(resposta.statusCode, 500);
        assert.equal(resposta.body.code, 'PDF_GENERATION_FAILED');
        assert.equal(resposta.body.pdf, undefined);
        assert.ok(!JSON.stringify(resposta.body).includes('falha interna de teste'), 'não expõe detalhes internos do gerador');
    });
  }
}

/** Sem UF informada, fontes regionais independentes devem contribuir sem afirmar cobertura nacional completa. */
test('DETRAN-CE entrega multas e valores a pagar mesmo com as fontes MG indisponíveis', async t => {
    const ocorrencia = { fonte: 'DETRAN-CE', identificador: 'CE12345678', orgaoAutuador: '106100',
        valor: 100, valorAPagar: 80, dataHoraMulta: '2026-09-19', dataVencimento: '2026-12-19',
        descricao: 'Infração da fixture', linhaDigitavel: null, local: null, uf: null };
    const { consultarPublica, chamadas } = await abrirApi(t, {
        der: new Error(), detran: new Error(), diario: new Error(),
        ce: { fonte: 'DETRAN-CE', ocorrencias: [ocorrencia], quantidade: 1, totalAPagarConhecido: 80 },
    });
    const { status, dados } = await consultarPublica(veiculo);
    assert.equal(status, 200);
    assert.equal(dados.data.debitosMultas.quantidade, 1);
    assert.equal(dados.data.debitosMultas.totalDebitoConhecido, 80);
    assert.equal(dados.data.dadosDoVeiculo.totalDebitoConhecido, 80);
    assert.equal(dados.data.debitosMultas.totalDebito, null);
    assert.equal(dados.consulta.coberturaNacionalCompleta, false);
    assert.ok(dados.consulta.fontesConsultadas.includes('DETRAN-CE'));
    assert.deepEqual(chamadas.ce.calls[0].arguments, [veiculo.placa, veiculo.renavam]);
    const { texto } = await lerRelatorio(dados.data.pdf);
    assert.ok(texto.includes('CE12345678'));
    assert.ok(texto.includes('80,00'));
});

test('DETRAN-CE vazio preserva diagnóstico da fonte sem promover zero ou sucesso no agregado', async t => {
    const { consultarPublica } = await abrirApi(t, {
        der: new Error(), detran: new Error(), diario: new Error(),
        ce: { fonte: 'DETRAN-CE', ocorrencias: [], quantidade: 0, totalAPagarConhecido: 0 },
    });
    const { status, dados } = await consultarPublica(veiculo);
    assert.equal(status, 502);
    assert.equal(dados.data.debitosMultas.quantidade, null);
    assert.equal(dados.data.debitosMultas.totalDebitoConhecido, null);
    assert.equal(dados.data.dadosDoVeiculo.totalDebitoConhecido, null);
    assert.equal(dados.consulta.situacaoMultas, 'nao_apuradas');
    assert.equal(dados.consulta.coberturaNacionalCompleta, false);
    assert.deepEqual(dados.consulta.resultadosPorFonte, [{ fonte: 'DETRAN-CE', quantidade: 0, totalAPagarConhecido: 0, abrangencia: 'fonte_consultada' }]);
    assert.ok(!dados.consulta.fontesIndisponiveis.includes('DETRAN_CE_UNAVAILABLE'));
});

test('DETRAN-CE vazio com dados fiscais mantém as multas agregadas desconhecidas', async t => {
    const { consultarPublica } = await abrirApi(t, {
        der: new Error(), detran: new Error(), diario: new Error(),
        ce: { fonte: 'DETRAN-CE', ocorrencias: [], quantidade: 0, totalAPagarConhecido: 0 },
        sef: { exercicios: [2026], consultadoEm: new Date().toISOString(),
            debitosIPVA: { ocorrencia: null, totalDebito: 0 }, debitosLicenciamento: { ocorrencia: null, totalDebito: null } },
    });
    const { status, dados } = await consultarPublica(veiculo);
    assert.equal(status, 200);
    assert.equal(dados.data.debitosMultas.quantidade, null);
    assert.equal(dados.data.debitosMultas.totalDebitoConhecido, null);
    assert.equal(dados.consulta.codigo, 'MULTAS_NAO_APURADAS');
    assert.equal(dados.consulta.resultadosPorFonte[0].quantidade, 0);
});

test('DETRAN-CE deduplica órgão e AIT com os editais sem confundir números de órgãos distintos', async t => {
    const base = { fonte: 'DETRAN-CE', valor: 100, dataHoraMulta: null, dataVencimento: null,
        descricao: null, linhaDigitavel: null, local: null, uf: null };
    const ocorrencias = [
        { ...base, identificador: 'AF00991234', orgaoAutuador: '113100', valorAPagar: 10 },
        { ...base, identificador: 'COMPART123', orgaoAutuador: '000100', valorAPagar: 20 },
        { ...base, identificador: 'COMPART123', orgaoAutuador: '106100', valorAPagar: 30 },
    ];
    const { consultarPublica } = await abrirApi(t, {
        der: new Error(), detran: new Error(), diario: resultados.diario,
        ce: { fonte: 'DETRAN-CE', ocorrencias, quantidade: 3, totalAPagarConhecido: 60 },
    });
    const { status, dados } = await consultarPublica(veiculo);
    assert.equal(status, 200);
    assert.equal(dados.data.debitosMultas.quantidade, 3);
    assert.equal(dados.data.debitosMultas.ocorrencia.filter(item => item.identificador === 'AF00991234').length, 1);
    assert.equal(dados.data.debitosMultas.ocorrencia.filter(item => item.identificador === 'COMPART123').length, 2);
    assert.equal(dados.data.debitosMultas.totalDebitoConhecido, 60);
});

test('DETRAN-CE não soma saldo de auto divergente entre fontes nem o restaura em outra duplicata', async t => {
    const base = { identificador: 'COMPART123', orgaoAutuador: '000100', valor: 100,
        dataHoraMulta: null, dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: null };
    const { consultarPublica } = await abrirApi(t, {
        der: new Error(), detran: new Error(), diario: new Error(),
        ce: { fonte: 'DETRAN-CE', quantidade: 2, totalAPagarConhecido: 15, ocorrencias: [
            { ...base, fonte: 'DETRAN-CE', valorAPagar: 10 },
            { ...base, fonte: 'DETRAN-CE', identificador: 'OUTRO1234', valorAPagar: 5 },
        ] },
        santos: [
            { ...base, fonte: 'CET-SANTOS', valorAPagar: 20 },
            { ...base, fonte: 'CET-SANTOS', valorAPagar: 10 },
        ],
    });
    const { dados } = await consultarPublica(veiculo);
    assert.equal(dados.data.debitosMultas.quantidade, 2);
    assert.equal(dados.data.debitosMultas.ocorrencia.find(item => item.identificador === 'COMPART123').valorAPagar, null);
    assert.equal(dados.data.debitosMultas.totalDebitoConhecido, 5);
});

for (const incluirPagas of [false, true]) {
    /** O pagamento municipal precisa valer também para a cópia CE, sem alcançar um AIT de outro órgão. */
    test('CE e SETTRAN conciliam auto pago sem manter cobrança duplicada, incluirPagas=' + incluirPagas, async t => {
        const publicado = { fonte: 'SETTRAN-Uberlândia', identificador: 'MUNIC0001', valor: 130.16,
            dataHoraMulta: '2024-05-21', dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: 'MG' };
        const ceara = { fonte: 'DETRAN-CE', quantidade: 2, totalAPagarConhecido: 100, ocorrencias: [
            { ...publicado, fonte: 'DETRAN-CE', orgaoAutuador: '254030', valorAPagar: 80 },
            { ...publicado, fonte: 'DETRAN-CE', orgaoAutuador: '000100', valorAPagar: 20 },
        ] };
        const { consultarPublica, consultasDeSituacao } = await abrirApi(t, {
            der: new Error(), detran: new Error(), diario: new Error(), ce: ceara,
            uberlandia: [publicado], acervoUberlandia: [{ ...publicado }],
            situacaoUberlandia: async () => ({ situacao: 'paga', ocorrencia: { ...publicado, descricao: 'Pagamento confirmado' } }),
        });
        const { status, dados } = await consultarPublica({ ...veiculo, incluirPagas });
        const multas = dados.data.debitosMultas;
        assert.equal(status, 200);
        assert.equal(consultasDeSituacao.callCount(), 1);
        assert.deepEqual(consultasDeSituacao.calls[0].arguments, [veiculo.placa, veiculo.renavam, 'MUNIC0001']);
        assert.equal(multas.quantidade, incluirPagas ? 2 : 1);
        assert.equal(multas.ocorrencia.find(item => item.orgaoAutuador === '000100').valorAPagar, 20);
        const municipal = multas.ocorrencia.find(item => item.orgaoAutuador === '254030');
        if (incluirPagas) assert.equal(municipal.valorAPagar, null);
        else assert.equal(municipal, undefined);
        assert.equal(multas.totalDebitoConhecido, 20);
        assert.equal(dados.data.dadosDoVeiculo.totalDebitoConhecido, 20);
        assert.equal(multas.totalDebito, null);
        assert.ok(dados.consulta.fontesConsultadas.includes('UBERLANDIA-SITUACAO'));
        assert.equal(dados.consulta.resultadosPorFonte[0].totalAPagarConhecido, 100);
    });
}

/** O código oficial do órgão permite conferir o auto CE mesmo sem encontrá-lo em um acervo municipal. */
test('CE com órgão de Uberlândia confirma pagamento mesmo sem publicação SETTRAN', async t => {
    const registro = { fonte: 'DETRAN-CE', orgaoAutuador: '254030', identificador: 'MUNIC0002', valor: 130.16,
        valorAPagar: 80, dataHoraMulta: null, dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: null };
    const { consultarPublica, consultasDeSituacao } = await abrirApi(t, {
        der: new Error(), detran: new Error(), diario: new Error(),
        ce: { fonte: 'DETRAN-CE', quantidade: 1, totalAPagarConhecido: 80, ocorrencias: [registro] },
        situacaoUberlandia: async () => ({ situacao: 'paga', ocorrencia: {
            ...registro, fonte: 'SETTRAN-Uberlândia', valorAPagar: undefined, descricao: 'Pagamento confirmado',
        } }),
    });
    const { dados } = await consultarPublica({ ...veiculo, incluirPagas: true });
    assert.equal(consultasDeSituacao.callCount(), 1);
    assert.equal(dados.data.debitosMultas.quantidade, 1);
    assert.equal(dados.data.debitosMultas.ocorrencia[0].valorAPagar, null);
    assert.equal(dados.data.debitosMultas.ocorrencia[0].valor, 130.16);
    assert.equal(dados.data.debitosMultas.totalDebitoConhecido, null);
});

/** A união não pode apagar a cobrança CE quando o órgão confirma que o mesmo auto continua em aberto. */
test('CE e SETTRAN preservam um único auto em aberto com valor a pagar conhecido', async t => {
    const publicado = { fonte: 'SETTRAN-Uberlândia', identificador: 'MUNIC0003', valor: null,
        dataHoraMulta: null, dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: 'MG' };
    const { consultarPublica, consultasDeSituacao } = await abrirApi(t, {
        der: new Error(), detran: new Error(), diario: new Error(), uberlandia: [publicado],
        ce: { fonte: 'DETRAN-CE', quantidade: 1, totalAPagarConhecido: 80, ocorrencias: [
            { ...publicado, fonte: 'DETRAN-CE', orgaoAutuador: '254030', valor: 130.16, valorAPagar: 80 },
        ] },
        situacaoUberlandia: async () => ({ situacao: 'em_aberto', ocorrencia: { ...publicado, valor: 130.16, local: 'Local confirmado' } }),
    });
    const { dados } = await consultarPublica(veiculo);
    assert.equal(consultasDeSituacao.callCount(), 1);
    assert.equal(dados.data.debitosMultas.quantidade, 1);
    assert.equal(dados.data.debitosMultas.ocorrencia[0].local, 'Local confirmado');
    assert.equal(dados.data.debitosMultas.totalDebitoConhecido, 80);
});

test('consulta pública genérica reúne Santos e Diário MG sem exigir UF e expõe somente as fontes acionadas', async t => {
    const registro = { fonte: 'CET-SANTOS', identificador: 'SANTOS0001', valor: null,
        dataHoraMulta: '2024-05-21', dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: null };
    const { consultarPublica, chamadas, consultasFiscais } = await abrirApi(t, {
        der: new Error('DER indisponível'), detran: new Error('Portal estadual indisponível'),
        diario: resultados.diario, santos: [registro, { ...registro }],
    });
    const { status, dados } = await consultarPublica({ placa: 'tst-1c34', renavam: '123456789', ...periodo });

    assert.equal(status, 200);
    assert.deepEqual(Object.keys(dados).sort(), ['consulta', 'data', 'homolog']);
    assert.equal(dados.homolog, false);
    assert.equal(dados.consulta.status, 'parcial');
    assert.equal(dados.consulta.codigo, 'CONSULTA_PARCIAL');
    assert.equal(dados.consulta.situacaoMultas, 'ocorrencias_encontradas');
    assert.equal(dados.consulta.coberturaNacionalCompleta, false);
    assert.deepEqual(dados.consulta.fontesConsultadas, [
        'AMM-MG', 'CET-SANTOS', 'DER-MG', 'DER-MG-EDITAIS', 'DETRAN-CE', 'DETRAN-MG', 'DIARIO-MG', 'SEF-MG',
        'UBERLANDIA-ACERVO', 'UBERLANDIA-DIARIO',
    ]);
    assert.ok(dados.consulta.fontesIndisponiveis.includes('DER_MG_PORTAL_UNAVAILABLE'));
    assert.ok(dados.consulta.fontesIndisponiveis.includes('MG_PORTAL_UNAVAILABLE'));
    assert.deepEqual(dados.data.debitosMultas.ocorrencia.map(item => [item.fonte, item.identificador]), [
        ['DETRAN-MG', 'AF00991234'], ['CET-SANTOS', 'SANTOS0001'],
    ]);
    assert.equal(dados.data.debitosMultas.quantidade, 2);
    assert.equal(dados.data.debitosMultas.totalDebito, null);
    assert.equal(dados.data.dadosDoVeiculo.totalDebito, null);
    assert.deepEqual(chamadas.santos.calls[0].arguments, [veiculo.placa, periodo.dataInicial, periodo.dataFinal]);
    assert.deepEqual(consultasFiscais.calls[0].arguments, [veiculo.placa, '00123456789']);
});

/** Indisponibilidade completa não pode aparecer como lista vazia nem saldo quitado. */
test('consulta pública genérica sem fontes disponíveis retorna 502 e mantém débitos desconhecidos', async t => {
    const { consultarPublica } = await abrirApi(t, {
        der: new Error(), detran: new Error(), diario: new Error(), santos: new Error(),
    });
    const { status, dados } = await consultarPublica(veiculo);

    assert.equal(status, 502);
    assert.equal(dados.consulta.status, 'inconclusiva');
    assert.equal(dados.consulta.codigo, 'CONSULTA_INCONCLUSIVA');
    assert.equal(dados.consulta.situacaoMultas, 'nao_apuradas');
    assert.match(dados.consulta.mensagem, /não.*apurar/i);
    assert.equal(dados.consulta.coberturaNacionalCompleta, false);
    assert.ok(dados.consulta.fontesIndisponiveis.includes('SANTOS_EDITAIS_UNAVAILABLE'));
    assert.ok(dados.consulta.fontesIndisponiveis.includes('MG_SEF_INDISPONIVEL'));
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null, totalDebitoConhecido: null });
    for (const grupo of ['dadosDoVeiculo', 'debitosIPVA', 'debitosLicenciamento']) {
        assert.equal(dados.data[grupo].totalDebito, null, grupo);
        assert.equal(dados.data[grupo].totalDebitoConhecido, null, grupo);
    }
});

/** IPVA quitado não confirma a consulta de multas, mesmo quando a resposta contém dados fiscais úteis. */
test('consulta pública genérica com IPVA zero identifica multas não apuradas no diagnóstico', async t => {
    const { consultarPublica } = await abrirApi(t, {
        der: new Error(), detran: new Error(), diario: new Error(),
        sef: {
            exercicios: [2026], consultadoEm: new Date().toISOString(),
            debitosIPVA: { ocorrencia: null, totalDebito: 0 },
            debitosLicenciamento: { ocorrencia: null, totalDebito: null },
        },
    });
    const { status, dados } = await consultarPublica(veiculo);
    assert.equal(status, 200);
    assert.equal(dados.data.debitosIPVA.totalDebito, 0);
    assert.equal(dados.data.debitosMultas.quantidade, null);
    assert.equal(dados.consulta.codigo, 'MULTAS_NAO_APURADAS');
    assert.equal(dados.consulta.situacaoMultas, 'nao_apuradas');
    assert.match(dados.consulta.mensagem, /multas.*desconhecid/i);
});

/** Zero confirmado por uma fonte não representa ausência nacional de infrações. */
test('consulta pública genérica com lista vazia confirmada limita a conclusão às fontes', async t => {
    const { consultarPublica } = await abrirApi(t, {
        der: new Error(), detran: { ...veiculo, multas: [] }, diario: new Error(),
    });
    const { status, dados } = await consultarPublica(veiculo);
    assert.equal(status, 200);
    assert.equal(dados.data.debitosMultas.quantidade, 0);
    assert.equal(dados.consulta.codigo, 'CONSULTA_PARCIAL');
    assert.equal(dados.consulta.situacaoMultas, 'sem_ocorrencias_nas_fontes');
    assert.equal(dados.consulta.coberturaNacionalCompleta, false);
    assert.match(dados.consulta.mensagem, /não.*ausência nacional/i);
});

/** A lista de fontes acompanha chamadas efetivas, inclusive situação municipal, sem duplicar o histórico da placa. */
test('consulta pública genérica registra fontes condicionais e deduplica fontes e autos da placa anterior confirmada', async t => {
    const municipal = { fonte: 'SETTRAN-Uberlândia', identificador: 'MUNIC0001', valor: null,
        dataHoraMulta: '2024-05-21', dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: 'MG' };
    const santos = { ...municipal, fonte: 'CET-SANTOS', identificador: 'SANTOS0001', uf: null };
    const { consultarPublica, chamadas, consultasDeSituacao } = await abrirApi(t, {
        der: { ...resultados.der, autos: [{ ...auto, placa: 'TST1234' }] },
        santos: async () => [{ ...santos }], uberlandia: async () => [{ ...municipal }],
        situacaoUberlandia: async () => ({ situacao: 'em_aberto', ocorrencia: municipal }),
    });
    const { status, dados } = await consultarPublica({ ...veiculo, ...periodo });

    assert.equal(status, 200);
    assert.deepEqual(dados.consulta.fontesConsultadas, [
        'AMM-MG', 'CET-SANTOS', 'DER-MG', 'DETRAN-CE', 'DETRAN-MG', 'DIARIO-MG', 'SEF-MG',
        'UBERLANDIA-ACERVO', 'UBERLANDIA-DIARIO', 'UBERLANDIA-SITUACAO',
    ]);
    assert.equal(chamadas.editaisDer.callCount(), 0);
    assert.equal(consultasDeSituacao.callCount(), 1);
    assert.deepEqual(chamadas.santos.calls.map(chamada => chamada.arguments), [
        [veiculo.placa, periodo.dataInicial, periodo.dataFinal], ['TST1234', periodo.dataInicial, periodo.dataFinal],
    ]);
    assert.deepEqual(dados.data.debitosMultas.ocorrencia.map(item => item.identificador), ['DER000123', 'MUNIC0001', 'SANTOS0001']);
    assert.equal(dados.data.debitosMultas.quantidade, 3);
    assert.equal(dados.data.debitosMultas.totalDebito, null);
});

for (const [cenario, entrada] of [
    ['placa ausente', { renavam: veiculo.renavam }],
    ['placa inválida', { ...veiculo, placa: '1234567' }],
    ['Renavam ausente', { placa: veiculo.placa }],
    ['Renavam numérico', { ...veiculo, renavam: 123456789 }],
    ['Renavam inválido', { ...veiculo, renavam: '123' }],
    ['período incompleto', { ...veiculo, dataInicial: '2024-01-01' }],
    ['incluirPagas inválido', { ...veiculo, incluirPagas: 'true' }],
    ['fonte não suportada', { ...veiculo, fonte: 'br' }],
]) {
    test('consulta pública genérica rejeita ' + cenario + ' sem acionar serviços', async t => {
        const { consultarPublica, chamadas, consultasFiscais, consultasDeSituacao } = await abrirApi(t);
        const { status, dados } = await consultarPublica(entrada);
        assert.equal(status, 400);
        assert.equal(dados.code, 'CONSULTA_INVALID_INPUT');
        for (const chamada of [...Object.values(chamadas), consultasFiscais, consultasDeSituacao]) assert.equal(chamada.callCount(), 0);
    });
}

for (const credencial of [null, 'token-incorreto']) {
    test('consulta pública genérica bloqueia token ' + (credencial === null ? 'ausente' : 'inválido') + ' sem acionar serviços', async t => {
        const { consultarPublica, chamadas, consultasFiscais, consultasDeSituacao } = await abrirApi(t);
        const { status } = await consultarPublica(veiculo, credencial);
        assert.equal(status, 401);
        for (const chamada of [...Object.values(chamadas), consultasFiscais, consultasDeSituacao]) assert.equal(chamada.callCount(), 0);
    });
}

test('a Fazenda sozinha preenche IPVA e licenciamento na resposta padrão', async t => {
    const sef = {
        exercicios: [2026, 2025], consultadoEm: new Date().toISOString(),
        debitosIPVA: { ocorrencia: [{ exercicio: 2026, descricao: 'Parcela IPVA 3', valor: 125.42 }], totalDebito: 125.42 },
        debitosLicenciamento: { ocorrencia: null, totalDebito: 0 },
    };
    const { consultar, consultasFiscais } = await abrirApi(t, { sef });
    const { status, dados, headers } = await consultar({ placa: 'TST2C45', renavam: '123456789' });
    assert.deepEqual(consultasFiscais.calls[0].arguments, ['TST2C45', '00123456789']);
    assert.equal(status, 200);
    assert.deepEqual(dados.data.debitosIPVA, { ...sef.debitosIPVA, totalDebitoConhecido: 125.42 });
    assert.deepEqual(dados.data.debitosLicenciamento, { ...sef.debitosLicenciamento, totalDebitoConhecido: 0 });
    assert.equal(dados.data.dadosDoVeiculo.totalDebitoConhecido, 125.42);
    assert.equal(dados.data.debitosDPVAT.totalDebito, null);
    assert.equal(headers.get('x-mg-sef-status'), 'ok');
    assert.equal(headers.get('x-mg-sef-exercicios'), '2026,2025');
    assert.equal(headers.get('x-mg-sef-consultado-em'), sef.consultadoEm);
    assert.equal(headers.get('x-mg-dpvat-status'), 'historico_indisponivel');
    assert.match(headers.get('access-control-expose-headers'), /x-mg-sef-status/i);
});

test('o cabeçalho explica o saldo desconhecido e a consulta por placa dispensa a Fazenda', async t => {
    const { consultar, consultasFiscais } = await abrirApi(t);
    const indisponivel = await consultar(veiculo);
    assert.equal(indisponivel.headers.get('x-mg-sef-status'), 'MG_SEF_INDISPONIVEL');
    assert.equal(indisponivel.dados.data.debitosIPVA.totalDebito, null);
    assert.equal(indisponivel.headers.has('x-mg-sef-consultado-em'), false);
    const semRenavam = await consultar({ placa: veiculo.placa });
    assert.equal(semRenavam.headers.get('x-mg-sef-status'), 'renavam_necessario');
    assert.equal(consultasFiscais.callCount(), 1);
});

test('o cliente recebe o mesmo saldo e a emissão original se a Fazenda cair antes de uma hora', async t => {
    const controle = { placa: 'TST5A67', renavam: '00012345678' };
    const emissao = new Date(Date.now() - 40 * 60 * 1000).toISOString();
    const respostas = { sef: {
        exercicios: [2026], consultadoEm: emissao,
        debitosIPVA: { ocorrencia: null, totalDebito: 0 },
        debitosLicenciamento: { ocorrencia: null, totalDebito: 0 },
    } };
    const { consultar } = await abrirApi(t, respostas);
    const primeira = await consultar(controle);
    assert.equal(primeira.headers.get('x-mg-sef-status'), 'ok');
    respostas.sef = new Error('Fazenda fora do ar no teste');
    const segunda = await consultar(controle);
    assert.equal(segunda.status, 200);
    assert.equal(segunda.headers.get('x-mg-sef-status'), 'cache');
    assert.equal(segunda.headers.get('x-mg-sef-consultado-em'), emissao);
    const { pdf: primeiroPdf, ...primeirosDados } = primeira.dados.data;
    const { pdf: segundoPdf, ...segundosDados } = segunda.dados.data;
    assert.equal(segunda.dados.homolog, primeira.dados.homolog);
    assert.deepEqual(segundosDados, primeirosDados);
    const primeiroRelatorio = await lerRelatorio(primeiroPdf);
    const segundoRelatorio = await lerRelatorio(segundoPdf);
    assert.match(primeiroRelatorio.texto, /Status: ok/);
    assert.match(segundoRelatorio.texto, /Status: cache/);
    const emissaoNoPdf = texto => /Emissão fiscal: (.*?) · Brasília/.exec(texto)?.[1];
    assert.ok(emissaoNoPdf(primeiroRelatorio.texto));
    assert.equal(emissaoNoPdf(segundoRelatorio.texto), emissaoNoPdf(primeiroRelatorio.texto));
    const outroDocumento = await consultar({ ...controle, renavam: '00012345679' });
    assert.equal(outroDocumento.dados.data.debitosIPVA.totalDebito, null);
    assert.equal(outroDocumento.headers.has('x-mg-sef-consultado-em'), false);
});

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
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null, totalDebitoConhecido: null });
});

test('buscas públicas vazias não ocultam a falha das fontes do extrato', async t => {
    const { consultar } = await abrirApi(t, {
        der: new Error('Falha local no DER'),
        detran: new Error('Falha local no Detran'),
        diario: new Error('Falha local no Jornal'),
        uberlandia: [], amm: [], acervoUberlandia: [],
    });
    const { status, dados, headers } = await consultar(veiculo);

    assert.equal(status, 502);
    assert.equal(headers.get('x-mg-consulta-status'), 'inconclusiva');
    assert.deepEqual(headers.get('x-mg-fontes-indisponiveis')?.split(', '), [
        'DER_MG_EDITAIS_UNAVAILABLE', 'DER_MG_PORTAL_UNAVAILABLE', 'DETRAN_CE_UNAVAILABLE', 'DIARIO_MG_PORTAL_UNAVAILABLE',
        'MG_PORTAL_UNAVAILABLE', 'MG_SEF_INDISPONIVEL',
    ]);
    assert.match(headers.get('access-control-expose-headers'), /X-MG-Consulta-Status/);
    assert.match(headers.get('access-control-expose-headers'), /X-MG-Fontes-Indisponiveis/);
    assert.equal(dados.data.dadosDoVeiculo.chassi, null);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null, totalDebitoConhecido: null });
});

test('diagnósticos das fontes ficam restritos à consulta que falhou', async t => {
    const respostas = { ...resultados, diario: new Error('Falha do Jornal') };
    const { consultar } = await abrirApi(t, respostas);
    const primeira = await consultar(veiculo);
    assert.equal(primeira.status, 200);
    assert.equal(primeira.headers.get('x-mg-consulta-status'), 'parcial');
    assert.match(primeira.headers.get('x-mg-fontes-indisponiveis'), /DIARIO_MG_PORTAL_UNAVAILABLE/);

    respostas.diario = resultados.diario;
    const segunda = await consultar(veiculo);
    assert.equal(segunda.status, 200);
    assert.doesNotMatch(segunda.headers.get('x-mg-fontes-indisponiveis'), /DIARIO_MG_PORTAL_UNAVAILABLE/);
});

test('somente DER vazio retorna consulta inconclusiva quando as demais fontes falham', async t => {
    const { consultar, chamadas } = await abrirApi(t, {
        der: { ...resultados.der, autos: [] },
        detran: new Error('Falha local no Detran'),
        diario: new Error('Falha local no Jornal'),
    });
    const { status, dados } = await consultar({ ...veiculo, ...periodo });

    assert.equal(status, 502);
    for (const chamada of Object.values(chamadas)) assert.equal(chamada.callCount(), 1);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null, totalDebitoConhecido: null });
});

test('extrato público do Detran confirma lista vazia e quantidade zero, conservando saldo desconhecido', async t => {
    const { consultar, chamadas } = await abrirApi(t, {
        der: new Error('Falha local no DER'),
        detran: { ...resultados.detran, multas: [] },
        diario: new Error('Falha local no Jornal'),
    });
    const { status, dados } = await consultar(veiculo);
    assert.equal(status, 200);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: [], quantidade: 0, totalDebito: null, totalDebitoConhecido: 0 });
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
        assert.deepEqual(dados.data.dadosDoVeiculo, { ...veiculo, chassi: null, totalDebito: null, totalDebitoConhecido: null });
        assert.deepEqual(Object.keys(dados.data).sort(), [
            'dadosDoVeiculo', 'debitosDPVAT', 'debitosIPVA', 'debitosLicenciamento', 'debitosMultas',
            'outrosDebitos', 'pdf', 'restricoes',
        ]);
        assert.ok(/^http:\/\/.+\/relatorios\/[a-f0-9]{48}\.pdf$/.test(dados.data.pdf));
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
    assert.equal(status, 502);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null, totalDebitoConhecido: null });
});

test('apenas placa com fontes públicas indisponíveis retorna 502 e conserva débito desconhecido', async t => {
    const { consultar, chamadas } = await abrirApi(t, { ...resultados, diario: new Error('Falha local no Jornal') });
    const { status, dados } = await consultar({ placa: veiculo.placa });

    assert.equal(status, 502);
    assert.equal(chamadas.diario.callCount(), 1);
    assert.equal(chamadas.editaisDer.callCount(), 1);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null, totalDebitoConhecido: null });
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
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: [ocorrencia], quantidade: 1, totalDebito: null, totalDebitoConhecido: null });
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
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: [registro], quantidade: 1, totalDebito: null, totalDebitoConhecido: null });
});

/** Editais repetidos comprovam o mesmo auto; não comprovam saldo exigível nem o total nacional de multas. */
test('CET-Santos sozinha inclui o auto uma vez na resposta padrão e recebe a placa e o período normalizados', async t => {
    const registro = { fonte: 'CET-SANTOS', identificador: 'SANTOS0001', valor: null,
        dataHoraMulta: '2024-05-21', dataVencimento: null, descricao: 'Infração publicada', linhaDigitavel: null, local: null, uf: null };
    const { consultar, chamadas } = await abrirApi(t, { santos: [registro, { ...registro }] });
    const { status, dados, headers } = await consultar({
        placa: 'tst-1c34', dataInicial: '2020-01-01', dataFinal: periodo.dataFinal, anoFabricacao: 2024,
    });

    assert.equal(status, 200);
    assert.deepEqual(chamadas.santos.calls.map(c => c.arguments), [[veiculo.placa, '2024-01-01', periodo.dataFinal]]);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: [registro], quantidade: 1, totalDebito: null, totalDebitoConhecido: null });
    assert.equal(dados.data.dadosDoVeiculo.totalDebito, null);
    assert.equal(dados.data.dadosDoVeiculo.totalDebitoConhecido, null);
    assert.equal(headers.get('x-mg-consulta-status'), 'parcial');
});

/** Uma fonte indisponível deve continuar desconhecida, em vez de afirmar que o veículo não tem multas. */
test('falha da CET-Santos aparece no cabeçalho sem produzir quantidade zero', async t => {
    const { consultar } = await abrirApi(t, { santos: new Error('Editais indisponíveis no teste') });
    const { status, dados, headers } = await consultar({ placa: veiculo.placa, ...periodo });

    assert.equal(status, 502);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null, totalDebitoConhecido: null });
    assert.equal(headers.get('x-mg-consulta-status'), 'inconclusiva');
    assert.ok(headers.get('x-mg-fontes-indisponiveis').split(', ').includes('SANTOS_EDITAIS_UNAVAILABLE'));
});

/** O histórico só amplia a busca quando o DER confirma a placa anterior para o mesmo veículo. */
test('CET-Santos pesquisa a placa anterior confirmada e une seus autos sem duplicar o mesmo AIT', async t => {
    const placaAnterior = 'TST1234';
    const registro = { fonte: 'CET-SANTOS', identificador: 'SANTOS0001', valor: null,
        dataHoraMulta: '2024-05-21', dataVencimento: null, descricao: null, linhaDigitavel: null, local: null, uf: null };
    const anterior = { ...registro, identificador: 'SANTOS0002' };
    const { consultar, chamadas } = await abrirApi(t, {
        der: { ...resultados.der, autos: [{ ...auto, placa: placaAnterior }] },
        santos: async placa => placa === placaAnterior ? [{ ...registro }, anterior] : [registro],
    });
    const { status, dados } = await consultar({ ...veiculo, ...periodo });

    assert.equal(status, 200);
    assert.deepEqual(chamadas.santos.calls.map(c => c.arguments), [
        [veiculo.placa, periodo.dataInicial, periodo.dataFinal],
        [placaAnterior, periodo.dataInicial, periodo.dataFinal],
    ]);
    assert.deepEqual(dados.data.debitosMultas.ocorrencia.filter(item => item.fonte === 'CET-SANTOS'), [registro, anterior]);
    assert.equal(dados.data.debitosMultas.quantidade, 3);
    assert.equal(dados.data.debitosMultas.totalDebito, null);
    assert.equal(chamadas.der.callCount(), 1);
});

test('edital de autuação e penalidade do acervo histórico chegam juntos à resposta por placa', async t => {
    const autoAntigo = { identificador: 'MUNIC0002', fonte: 'SETTRAN-Uberlândia', descricao: 'Conversão proibida',
        dataHoraMulta: '2023-04-26', uf: 'MG', valor: null, dataVencimento: null, linhaDigitavel: null, local: null };
    const { consultar, chamadas } = await abrirApi(t, { acervoUberlandia: [autoAntigo, { ...autoAntigo, valor: 195.23 }] });
    const janela = { dataInicial: '2023-01-01', dataFinal: '2023-12-31' };
    const { status, dados } = await consultar({ placa: veiculo.placa, ...janela });
    assert.equal(status, 200);
    assert.deepEqual(chamadas.acervoUberlandia.calls[0].arguments, [veiculo.placa, janela.dataInicial, janela.dataFinal]);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: [{ ...autoAntigo, valor: 195.23 }], quantidade: 1, totalDebito: null, totalDebitoConhecido: null });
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
