const assert = require('node:assert/strict');
const { test } = require('node:test');
const axios = require('axios');
const { diarioUberlandia, descreverErroDiarioUberlandia } = require('../dist/utils/diarioUberlandia');

const origem = 'https://diario.uberlandia.mg.gov.br';
const placa = 'TST1C34';
const autuacao = 'EDITAL DE NOTIFICAÇÃO DE AUTUAÇÃO POR INFRAÇÃO DE TRÂNSITO';
const penalidade = 'EDITAL DE NOTIFICAÇÃO DE PENALIDADE POR INFRAÇÃO DE TRÂNSITO';
const secretaria = 'A Secretaria Municipal Trânsito e Transportes de Uberlândia - SETTRAN';

function busca(termo, links = [], pagina = 1, ultima = 1) {
    const paginar = n => '/busca?' + new URLSearchParams({ 'BuscaSearch[q]': termo, page: n });
    const lista = links.map(([titulo, href]) => `<div class="box-publicacao"><h4><a href="${href}">${titulo}</a></h4></div>`).join('');
    const navegacao = ultima === 1 ? '' : `<ul class="pagination">
        <li class="active"><a data-page="${pagina - 1}">${pagina}</a></li>
        <li class="next${pagina === ultima ? ' disabled' : ''}">${pagina === ultima ? '<span>»</span>' : `<a href="${paginar(pagina + 1)}">»</a>`}</li>
        <li class="last${pagina === ultima ? ' disabled' : ''}">${pagina === ultima ? '<span>Última</span>' : `<a href="${paginar(ultima)}">Última</a>`}</li></ul>`;
    const conteudo = lista ? `<div class="publicacao">${lista}</div>` : '<div class="box-solicitacao"><strong>Como funciona a Busca</strong></div>';
    return `<form action="/busca"><input name="BuscaSearch[q]" value="${termo}"></form>${conteudo}${navegacao}`;
}

function edital(titulo, linhas, temValor = true) {
    const celula = texto => `<td><p>${texto}</p></td>`;
    const cabecalho = ['Placa', 'Nro. AIT', 'Data', 'Cód Infr / Desdobr.', ...(temValor ? ['Valor'] : []), 'Vencimento da notificação'];
    return `<h2>${titulo}</h2><p>${secretaria}</p>
        <table><tr>${cabecalho.map(celula).join('')}</tr>
        ${linhas.map(l => '<tr>' + l.map(celula).join('') + '</tr>').join('')}</table>
        <table><tr><td>Infr / Desdobr</td><td>Descrição da Infração</td></tr>
        <tr><td>500-01</td><td>Descrição fictícia</td></tr></table>`;
}

function simular(t, responder) {
    const acessos = [];
    t.mock.method(axios, 'get', async entrada => {
        const url = new URL(entrada);
        assert.equal(url.origin, origem);
        acessos.push(url);
        const resposta = responder(url, url.searchParams.get('BuscaSearch[q]'), Number(url.searchParams.get('page') || 1));
        assert.ok(resposta !== undefined, 'URL inesperada ' + url.pathname);
        if (typeof resposta !== 'string') return resposta;
        return { status: 200, data: resposta, headers: { 'content-type': 'text/html; charset=utf-8' } };
    });
    return acessos;
}

test('confere a placa na linha, percorre ambas as grafias e conserva valor publicado em outro edital do mesmo AIT', async t => {
    const registros = {
        '/documento/view/20': edital(autuacao, [
            ['OUT0A00', 'AB99999999', '25/01/2024', '500-01', '20/09/2024'],
            ['TST-1C34', 'AB00000011', '10/02/2024', '500-01', '20/09/2024'],
        ], false),
        '/documento/view/21': edital(penalidade, [
            ['TST1C34', 'AB00000011', '10/02/2024', '500-01', '1.234,56', '20/09/2024'],
            ['TST1C340', 'AB99999998', '10/02/2024', '500-01', '9,00', '20/09/2024'],
        ]),
    };
    const acessos = simular(t, (url, termo, pagina) => {
        if (url.pathname !== '/busca') return registros[url.pathname];
        if (termo.includes('-')) return busca(termo, [[penalidade, '/documento/view/21']]);
        if (pagina === 1) return busca(termo, [['EDITAL DE CONCURSO', '/documento/view/999'], [autuacao, '/documento/view/20']], 1, 2);
        return busca(termo, [[penalidade, '/documento/view/21']], 2, 2);
    });
    const autos = await diarioUberlandia.consultar('tst-1c34');
    assert.deepEqual(autos, [{
        fonte: 'SETTRAN-Uberlândia', uf: 'MG', identificador: 'AB00000011', dataHoraMulta: '2024-02-10',
        valor: 1234.56, descricao: 'Descrição fictícia', dataVencimento: null, linhaDigitavel: null, local: null,
    }]);
    assert.deepEqual(acessos.filter(u => u.pathname === '/busca').map(u =>
        [u.searchParams.get('BuscaSearch[q]'), Number(u.searchParams.get('page') || 1)]), [[placa, 1], [placa, 2], ['TST-1C34', 1]]);
    assert.equal(acessos.filter(u => u.pathname === '/documento/view/21').length, 1);
    assert.ok(acessos.every(u => !u.href.includes('999')));
});

test('a página de ajuda exibida para as duas buscas válidas representa ausência de referência municipal', async t => {
    const acessos = simular(t, (_, termo) => busca(termo));
    assert.deepEqual(await diarioUberlandia.consultar(placa), []);
    assert.equal(acessos.length, 2);
});

for (const [caso, responder, code] of [
    ['mudança de página', () => '<h1>Portal municipal</h1>', 'UBERLANDIA_DIARIO_CHANGED'],
    ['termo divergente', () => busca('OUT0A00'), 'UBERLANDIA_DIARIO_CHANGED'],
    ['destino externo', (_, termo) => busca(termo, [[penalidade, 'https://example.invalid/documento/view/2']]), 'UBERLANDIA_DIARIO_CHANGED'],
    ['edital sem cabeçalho', (u, termo) => u.pathname === '/busca' ? busca(termo, [[penalidade, '/documento/view/20']]) : '<h2>' + penalidade + '</h2><p>' + secretaria + '</p>', 'UBERLANDIA_DIARIO_CHANGED'],
    ['limite de paginação', (_, termo, pagina) => busca(termo, [[autuacao, '/documento/view/1']], pagina, 1000), 'UBERLANDIA_DIARIO_LIMIT'],
    ['falha na segunda página', (u, termo, pagina) => pagina === 1 ? busca(termo, [[autuacao, '/documento/view/1']], 1, 2) : { status: 503 }, 'UBERLANDIA_DIARIO_UNAVAILABLE'],
]) {
    test(caso + ' impede que a fonte retorne uma lista parcial ou vazia', async t => {
        simular(t, responder);
        await assert.rejects(() => diarioUberlandia.consultar(placa), erro => {
            assert.equal(descreverErroDiarioUberlandia(erro).code, code);
            return true;
        });
    });
}
