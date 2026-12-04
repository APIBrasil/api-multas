const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const { diarioMunicipalAMM, descreverErroDiarioMunicipalAMM } = require('../dist/utils/diarioMunicipalAMM');

const intervalo = ['2024-01-01', '2024-12-31'];
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
function pesquisa(params, ids = [], pagina = 1, paginas = 1) {
    const fields = ['texto', 'dataInicio', 'dataFim'].map(name => `<input name="busca_avancada[${name}]" value="${escape(params.get(`busca_avancada[${name}]`) || '')}">`).join('');
    const cards = ids.map(id => `<li class="materia-card"><h2 class="materia-card__titulo"><a href="/amm-mg/materia/${id}">Edital de trânsito</a></h2><dl class="materia-card__dados"><div><dt>Circulação</dt><dd>10/02/2024</dd></div></dl></li>`).join('');
    const next = new URLSearchParams(params); next.set('busca_avancada[pagina]', String(pagina + 1));
    return `<form>${fields}</form>${cards ? `<ul class="lista-materias">${cards}</ul>` : '<p>Nenhuma matéria encontrada com esses filtros. Tente ampliar o período ou usar menos palavras na busca.</p>'}${paginas > 1 ? `<div>Página ${pagina} de ${paginas}</div>${pagina < paginas ? `<a class="paginacao__item" href="/amm-mg/pesquisar?${escape(next.toString())}">Próxima ›</a>` : ''}` : ''}`;
}

function materia({ entidade = 'PREFEITURA DE MUNICÍPIO TESTE', titulo = 'EDITAL DE NOTIFICAÇÃO DE PENALIDADE DE MULTA POR INFRAÇÃO DE TRÂNSITO', linhas, cabeçalhos = ['PLACA', 'NRO AIT', 'DATA DA INFRAÇÃO', 'CÓDIGO INFRAÇÃO', 'VALOR DA MULTA', 'VENCIMENTO DA NOTIFICAÇÃO'] }) {
    return `<article class="documento"><h1 class="documento__entidade">${entidade}</h1><h5>${titulo}</h5><p>O Departamento Municipal de Trânsito notifica os proprietários dos veículos relacionados.</p><table class="mat"><tr>${cabeçalhos.map(c => `<td><b>${c}</b></td>`).join('')}</tr>${linhas.map(l => `<tr>${l.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></article>`;
}

async function portal(t, buscar, materias) {
    const app = express();
    const consultas = [];
    app.get('/amm-mg/pesquisar', (req, res) => {
        const params = new URL(req.originalUrl, 'http://local').searchParams;
        consultas.push(params);
        const result = buscar(params);
        res.status(result.status || 200).send(result.html);
    });
    app.get('/amm-mg/materia/:id', (req, res) => {
        const resultado = materias[req.params.id];
        res.status(resultado ? 200 : 502).send(resultado || 'Indisponível');
    });
    const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    process.env.MG_AMM_URL = `http://127.0.0.1:${server.address().port}/amm-mg/`;
    return { consultas, consultar: () => diarioMunicipalAMM.consultar('tst-1c34', ...intervalo) };
}

/** Só a linha da placa e um AIT nomeado podem gerar ocorrência; edital não comprova dívida exigível. */
test('pesquisa todos os municípios, percorre páginas e deduplica o AIT enriquecendo dados explícitos', async t => {
    const { consultar, consultas } = await portal(t, params => {
        const pagina = Number(params.get('busca_avancada[pagina]'));
        return { html: pesquisa(params, pagina === 1 ? ['AAAA0001'] : ['BBBB0002'], pagina, 2) };
    }, {
        AAAA0001: materia({ linhas: [['TST1C34', 'AG10000001', '09/02/2024', '5541-2', '', '10/03/2024'], ['OUT1234', 'SEGREDO99', '09/02/2024', '5541-2', '99,00', '10/03/2024']] }),
        BBBB0002: materia({ linhas: [['TST-1C34', 'AG10000001', '09/02/2024', '5541-2', '195,23', '10/03/2024']] }),
    });
    const ocorrencias = await consultar();
    assert.deepEqual(ocorrencias, [{ dataHoraMulta: '2024-02-09', dataVencimento: null, descricao: 'Código da infração: 5541-2', fonte: 'PREFEITURA DE MUNICÍPIO TESTE (AMM-MG)', identificador: 'AG10000001', linhaDigitavel: null, local: null, uf: null, valor: 195.23 }]);
    assert.equal(consultas.length, 4);
    assert.deepEqual([...new Set(consultas.map(p => p.get('busca_avancada[texto]')))], ['"TST1C34"', '"TST-1C34"']);
    assert.ok(consultas.every(p => !p.get('busca_avancada[entidade]') && !p.get('busca_avancada[orgao]')));
    assert.ok(!JSON.stringify(ocorrencias).includes('SEGREDO99'));
});

test('não atribui o mesmo AIT de dois municípios ao mesmo órgão', async t => {
    const { consultar } = await portal(t, p => ({ html: pesquisa(p, ['AAAA0001', 'BBBB0002']) }), {
        AAAA0001: materia({ linhas: [['TST1C34', 'AG10000001', '09/02/2024', '5541-2', '195,23', '']] }),
        BBBB0002: materia({ entidade: 'PREFEITURA DE OUTRO MUNICÍPIO', linhas: [['TST1C34', 'AG10000001', '09/02/2024', '5541-2', '195,23', '']] }),
    });
    assert.equal((await consultar()).length, 2);
});

test('aceita somente vazio explícito do índice e ignora placa como prefixo de outro dado', async t => {
    const { consultar } = await portal(t, p => ({ html: pesquisa(p, p.get('busca_avancada[texto]').includes('-') ? [] : ['AAAA0001']) }), {
        AAAA0001: materia({ linhas: [['TST1C340', 'AG10000001', '09/02/2024', '5541-2', '195,23', '']] }),
    });
    assert.deepEqual(await consultar(), []);
});

test('uma tabela reconhecida de terceiros não valida outra tabela sem AIT para a placa consultada', async t => {
    const documento = materia({ linhas: [['OUT1234', 'AG10000001', '09/02/2024', '5541-2', '195,23', '']] })
        .replace('</article>', '<table><tr><td>PLACA</td><td>PROCESSO</td></tr><tr><td>TST1C34</td><td>AG10000002</td></tr></table></article>');
    const { consultar } = await portal(t, p => ({ html: pesquisa(p, ['AAAA0001']) }), { AAAA0001: documento });
    await assert.rejects(consultar, error => descreverErroDiarioMunicipalAMM(error).code === 'AMM_MG_CHANGED');
});

test('reconhece edital de trânsito por não identificação do condutor com AIT explícito', async t => {
    const { consultar } = await portal(t, p => ({ html: pesquisa(p, ['AAAA0001']) }), {
        AAAA0001: materia({ titulo: 'EDITAL DA NOTIFICAÇÃO DE AUTUAÇÃO DE INFRAÇÕES POR NÃO IDENTIFICAÇÃO DO CONDUTOR', linhas: [['TST1C34', 'AG10000001', '09/02/2024', '5002-0', '390,46', '']] }),
    });
    const ocorrencias = await consultar();
    assert.equal(ocorrencias.length, 1);
    assert.equal(ocorrencias[0].identificador, 'AG10000001');
    assert.equal(ocorrencias[0].valor, 390.46);
});

function continuacao(entre = '<p>&nbsp;</p>', segundaLinha = ['TST1C34', 'AG10000002', '10/02/2024', '5541-2', '195,23']) {
    const inicio = materia({ cabeçalhos: ['PLACA', 'NRO AIT', 'DATA DA INFRAÇÃO', 'CÓDIGO INFRAÇÃO', 'VALOR DA MULTA'], linhas: [['OUT1234', 'AG10000001', '09/02/2024', '5541-2', '195,23']] });
    return inicio.replace('</article>', `${entre}<table class="mat"><tr><td></td><td></td><td></td></tr><tr>${segundaLinha.map(c => `<td>${c}</td>`).join('')}</tr></table></article>`);
}

test('herda cabeçalhos em tabelas de continuação contíguas e conserva o valor publicado', async t => {
    const { consultar } = await portal(t, p => ({ html: pesquisa(p, ['AAAA0001']) }), { AAAA0001: continuacao() });
    const ocorrencias = await consultar();
    assert.equal(ocorrencias.length, 1);
    assert.equal(ocorrencias[0].identificador, 'AG10000002');
    assert.equal(ocorrencias[0].dataHoraMulta, '2024-02-10');
    assert.equal(ocorrencias[0].valor, 195.23);
});

test('aceita colspan visual da exportação Word quando todas as células semânticas continuam presentes', async t => {
    const documento = continuacao().replace('<td>TST1C34</td>', '<td colspan="2">TST1C34</td>');
    const { consultar } = await portal(t, p => ({ html: pesquisa(p, ['AAAA0001']) }), { AAAA0001: documento });
    assert.equal((await consultar())[0].valor, 195.23);
});

for (const [nome, documento] of [
    ['nova seção', continuacao('<h3>Outra seção — processos administrativos</h3>')],
    ['dimensão diferente', continuacao('<p></p>', ['TST1C34', 'AG10000002', '10/02/2024', '5541-2'])],
    ['tipo incompatível na posição da data', continuacao('<p></p>', ['TST1C34', 'AG10000002', 'PROCESSO', '5541-2', '195,23'])],
]) {
    test(`não herda o cabeçalho após ${nome}`, async t => {
        const { consultar } = await portal(t, p => ({ html: pesquisa(p, ['AAAA0001']) }), { AAAA0001: documento });
        await assert.rejects(consultar, error => descreverErroDiarioMunicipalAMM(error).code === 'AMM_MG_CHANGED');
    });
}

for (const titulo of ['EDITAL NAI 08-2026', 'EDITAL NIP 08-2026']) {
    test(`reconhece ${titulo} somente com órgão municipal de trânsito e tabela explícita`, async t => {
        const { consultar } = await portal(t, p => ({ html: pesquisa(p, ['AAAA0001']) }), {
            AAAA0001: materia({ titulo, linhas: [['TST1C34', 'AG10000001', '09/02/2024', '5541-2', '195,23', '']] }),
        });
        assert.equal((await consultar())[0].identificador, 'AG10000001');
    });
}

test('sigla NAI sem órgão municipal de trânsito não basta para atribuir um auto', async t => {
    const documento = materia({ titulo: 'EDITAL NAI 08-2026', linhas: [['TST1C34', 'AG10000001', '09/02/2024', '5541-2', '195,23', '']] })
        .replace('O Departamento Municipal de Trânsito notifica os proprietários dos veículos relacionados.', 'Aviso administrativo.');
    const { consultar } = await portal(t, p => ({ html: pesquisa(p, ['AAAA0001']) }), { AAAA0001: documento });
    assert.deepEqual(await consultar(), []);
});

for (const [nome, buscar, materias, codigo] of [
    ['resposta HTTP de erro', () => ({ status: 502, html: 'Erro' }), {}, 'AMM_MG_UNAVAILABLE'],
    ['captcha', () => ({ html: '<div class="g-recaptcha">Confirme</div>' }), {}, 'AMM_MG_CAPTCHA_REQUIRED'],
    ['HTML sem resultado explícito', () => ({ html: '<h1>Pesquisa</h1>' }), {}, 'AMM_MG_CHANGED'],
    ['página repetida', p => ({ html: pesquisa(p, ['AAAA0001'], 1, 2) }), { AAAA0001: materia({ linhas: [] }) }, 'AMM_MG_CHANGED'],
    ['orçamento excedido', p => ({ html: pesquisa(p, ['AAAA0001'], 1, 11) }), {}, 'AMM_MG_LIMIT_REACHED'],
    ['processo sem coluna AIT', p => ({ html: pesquisa(p, ['AAAA0001']) }), { AAAA0001: materia({ cabeçalhos: ['PLACA', 'PROCESSO'], linhas: [['TST1C34', 'AG10000001']] }) }, 'AMM_MG_CHANGED'],
    ['órgão diverso no edital municipal', p => ({ html: pesquisa(p, ['AAAA0001']) }), { AAAA0001: materia({ titulo: 'EDITAL DE INFRAÇÕES DE TRÂNSITO DO DETRAN-MG', linhas: [['TST1C34', 'AG10000001', '09/02/2024', '5541-2', '195,23', '']] }) }, 'AMM_MG_CHANGED'],
]) {
    test(`não declara ausência de ocorrências em caso de ${nome}`, async t => {
        const { consultar } = await portal(t, buscar, materias);
        await assert.rejects(consultar, error => descreverErroDiarioMunicipalAMM(error).code === codigo);
    });
}
