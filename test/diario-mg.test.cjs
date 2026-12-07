const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const routes = require('../dist/routes').default;

const token = 'token-local-do-teste-diario-mg';
const pedido = { fonte: 'diario', placa: 'TST1C34', dataInicial: '2024-02-28', dataFinal: '2024-02-29' };

async function consultarDiario(t, configurarJornal, body = pedido) {
    const app = express();
    app.use(express.json());
    app.use(routes);
    configurarJornal(app);

    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(() => new Promise(resolve => servidor.close(resolve)));
    const origem = `http://127.0.0.1:${servidor.address().port}`;
    process.env.MG_DIARIO_URL = origem;
    process.env.MG_URL = origem;
    process.env.MG_DER_URL = origem;
    process.env.MG_DER_EDITAIS_URL = origem + '/editais-der';
    process.env.TOKEN = token;
    process.env.NODE_ENV = 'production';

    const resposta = await fetch(`${origem}/multas/mg`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', token },
        body: JSON.stringify(body),
    });
    const dados = await resposta.json();
    if ((!body.fonte || body.fonte === 'todas') && [200, 502].includes(resposta.status)) {
        assert.deepEqual(Object.keys(dados).sort(), ['data', 'homolog']);
        assert.equal(dados.homolog, false);
        assert.deepEqual(Object.keys(dados.data).sort(), [
            'dadosDoVeiculo', 'debitosDPVAT', 'debitosIPVA', 'debitosLicenciamento', 'debitosMultas',
            'outrosDebitos', 'pdf', 'restricoes',
        ]);
    }
    return { status: resposta.status, dados };
}

const caminhoResultados = '/api/v1/Pesquisa/PesquisarJornaisPaginados';

function cartao(data, pagina, trecho) {
    return `<div class="card-publicacao">
        <h5 class="titulo-dados-jornal">Data: ${data} | Caderno: Diário do Executivo <span> | Página: ${pagina}</span></h5>
        <p class="trecho-pesquisado">${trecho}</p>
    </div>`;
}

function telaResultado(termo, total, conteudo, periodo = '28/02/2024 até 29/02/2024') {
    return `<h4 class="titulo-resultado-pesquisa-jornal">
        <strong class="titulo-resultado-highlight">${total}</strong>
        resultados encontrados para <strong>${termo}</strong>, no período de ${periodo}
    </h4>${conteudo}`;
}

const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const anoAtual = Number(hoje.slice(0, 4));
const inicioDezAnos = (anoAtual - 10) + hoje.slice(4).replace('-02-29', '-02-28');
const anoRecente = anoAtual - 3;

test('consulta combinada só por placa pesquisa dez anos no Jornal e sinaliza resultado inconclusivo sem dados', async t => {
    t.mock.method(require('../dist/utils/acervoUberlandia').acervoUberlandia, 'consultar', async () => []);
    t.mock.method(require('../dist/utils/diarioMunicipalAMM').diarioMunicipalAMM, 'consultar', async () => []);
    t.mock.method(require('../dist/utils/diarioUberlandia').diarioUberlandia, 'consultar', async () => []);
    t.mock.method(require('../dist/utils/editaisDerMG').editaisDerMG, 'consultar', async () => ({ publicacoes: [], ocorrencias: [] }));
    const pesquisas = [];
    const jornal = jornalLocal(() => paginaPesquisa(), { pesquisas });
    const { status, dados } = await consultarDiario(t, jornal, { placa: pedido.placa });

    assert.equal(status, 502);
    assert.equal(dados.homolog, false);
    assert.deepEqual(dados.data.debitosMultas, { ocorrencia: null, quantidade: null, totalDebito: null, totalDebitoConhecido: null });
    for (const filtros of pesquisas) {
        assert.equal(filtros.dataPublicacaoInicial, inicioDezAnos);
        assert.equal(filtros.dataPublicacaoFinal, hoje);
    }
    assert.deepEqual(pesquisas.map(f => f.textoPesquisa), ['TST1C34', 'TST-1C34']);
});

for (const [caso, campos, inicio, fim] of [
    ['dez anos com somente placa e fonte explícita', {}, inicioDezAnos, hoje],
    ['dez anos para fabricação anterior à janela', { anoFabricacao: anoAtual - 20 }, inicioDezAnos, hoje],
    ['fabricação recente numérica', { anoFabricacao: anoRecente }, `${anoRecente}-01-01`, hoje],
    ['fabricação recente em texto', { anoFabricacao: String(anoRecente) }, `${anoRecente}-01-01`, hoje],
    ['período explícito anterior à janela padrão', { dataInicial: '2013-04-05', dataFinal: '2013-05-06' }, '2013-04-05', '2013-05-06'],
    ['início explícito ajustado à fabricação', { anoFabricacao: '2020', dataInicial: '2019-10-15', dataFinal: '2020-03-31' }, '2020-01-01', '2020-03-31'],
]) {
    test(`Diário aplica o intervalo efetivo à busca: ${caso}`, async t => {
        const pesquisas = [];
        const jornal = jornalLocal(() => paginaPesquisa(), { pesquisas });
        const { status, dados } = await consultarDiario(t, jornal, { fonte: 'diario', placa: pedido.placa, ...campos });

        assert.equal(status, 200);
        assert.equal(dados.fonte, 'Jornal Minas Gerais');
        assert.deepEqual(dados.publicacoes, []);
        assert.equal(dados.filtros.dataInicial, inicio);
        assert.equal(dados.filtros.dataFinal, fim);
        assert.equal(pesquisas.length, 2);
        for (const filtros of pesquisas) {
            assert.equal(filtros.dataPublicacaoInicial, inicio);
            assert.equal(filtros.dataPublicacaoFinal, fim);
        }
    });
}

function registro(data, pagina, trecho) {
    return { dataPublicacao: data + 'T00:00:00', tipoCaderno: 'Diário do Executivo', pagina, textoResultado: trecho };
}

function paginaPesquisa(dados = [], total = dados.length, paginaAtual = 1) {
    return { dados, paginaAtual, totalDeRegistros: total, totalDePaginas: Math.ceil(total / 20), erros: [] };
}

function jornalLocal(resultado, { pesquisas = [], urls = [], carregadas = [], comResumo = true } = {}) {
    return app => {
        app.use((req, res, next) => {
            urls.push(req.originalUrl);
            next();
        });
        app.get('/pesquisa', (req, res) => {
            const filtros = JSON.parse(req.query.dadosPesquisa);
            pesquisas.push(filtros);
            const termo = filtros.textoPesquisa;
            const periodo = [filtros.dataPublicacaoInicial, filtros.dataPublicacaoFinal]
                .map(data => data.split('-').reverse().join('/')).join(' até ');
            const provisoria = telaResultado(termo, 0, '<p>Nenhum registro encontrado</p>', periodo);
            res.send(`<main>${provisoria}</main><ul class="pagination"></ul><script>
                ${cartao.toString()}
                ${telaResultado.toString()}
                async function abrirPagina(numero) {
                    const resposta = await fetch('${caminhoResultados}?termo=${encodeURIComponent(termo)}&pagina=' + numero);
                    if (!resposta.ok) return;
                    const pagina = await resposta.json();
                    const cartoes = pagina.dados.map(item => {
                        const data = item.dataPublicacao.slice(0, 10).split('-').reverse().join('/');
                        return cartao(data, item.pagina, item.textoResultado);
                    }).join('');
                    document.querySelector('main').innerHTML = ${comResumo}
                        ? telaResultado(${JSON.stringify(termo)}, pagina.totalDeRegistros, cartoes || '<p>Nenhum registro encontrado</p>', ${JSON.stringify(periodo)})
                        : '<section><h2>Índice de edições do Diário</h2></section>';
                    const paginacao = document.querySelector('.pagination');
                    if (pagina.totalDePaginas < 2) return;
                    const ultima = numero >= pagina.totalDePaginas;
                    paginacao.innerHTML = '<li class="item-pagina item-pagina-active"><a class="botao-pagina">' + numero + '</a></li>'
                        + '<li class="item-pagina botao-navegacao-unitaria ' + (ultima ? 'disabled' : '') + '">'
                        + '<a class="botao-pagina" aria-label="Próxima"><i class="fa fa-chevron-right">›</i></a></li>';
                    if (!ultima) paginacao.lastElementChild.onclick = () => abrirPagina(numero + 1);
                }
                abrirPagina(1);
            </script>`);
        });
        // O jornal exibe zero enquanto a requisição da própria página ainda está pendente.
        app.get(caminhoResultados, (req, res) => {
            const pagina = Number(req.query.pagina);
            carregadas.push({ termo: req.query.termo, pagina });
            const dados = resultado(req.query.termo, pagina);
            setTimeout(() => typeof dados === 'number' ? res.sendStatus(dados) : res.json(dados), 250);
        });
    };
}

for (const [caso, campos] of [
    ['placa inválida', { placa: 'TST-12' }],
    ['data fora do calendário', { dataInicial: '2023-02-29' }],
    ['data fora do formato ISO', { dataInicial: '28/02/2024' }],
    ['intervalo invertido', { dataInicial: '2024-03-01' }],
    ['data final ausente', { dataFinal: undefined }],
    ['ano de fabricação fracionário', { anoFabricacao: 2020.5 }],
    ['ano de fabricação com três dígitos', { anoFabricacao: '220' }],
    ['intervalo encerrado antes da fabricação', { anoFabricacao: 2025 }],
]) {
    test(`Diário rejeita ${caso} antes de contactar o jornal`, async t => {
        let acessos = 0;
        const { status, dados } = await consultarDiario(t, app => {
            app.get('*', (req, res) => {
                acessos++;
                res.sendStatus(500);
            });
        }, { ...pedido, ...campos, renavam: '00000000000' });

        assert.equal(status, 400);
        assert.equal(dados.code, 'DIARIO_MG_INVALID_INPUT');
        assert.equal(acessos, 0);
        assert.equal(dados.publicacoes, undefined);
    });
}

test('Diário comunica falha da origem sem devolver lista vazia', async t => {
    const { status, dados } = await consultarDiario(t, app => {
        app.get('*', (req, res) => res.status(503).send('Jornal temporariamente indisponível'));
    });

    assert.equal(status, 502);
    assert.equal(dados.code, 'DIARIO_MG_PORTAL_UNAVAILABLE');
    assert.equal(dados.publicacoes, undefined);
});

test('Diário informa exigência de CAPTCHA antes de interpretar o resultado', async t => {
    const { status, dados } = await consultarDiario(t, app => {
        app.get('/pesquisa', (req, res) => res.send('<iframe title="reCAPTCHA" src="/recaptcha"></iframe>'));
        app.get('/recaptcha', (req, res) => res.send('Confirme que você é humano.'));
    });

    assert.equal(status, 503);
    assert.equal(dados.code, 'DIARIO_MG_CAPTCHA_REQUIRED');
    assert.equal(dados.publicacoes, undefined);
});

test('Diário comunica timeout quando a página mantém o zero provisório durante uma busca pendente', async t => {
    const { status, dados } = await consultarDiario(t, app => {
        app.get('/pesquisa', (req, res) => {
            const { textoPesquisa } = JSON.parse(req.query.dadosPesquisa);
            res.send(telaResultado(textoPesquisa, 0, '<p>Nenhum registro encontrado</p>')
                + `<script>fetch('${caminhoResultados}').then(resposta => resposta.text())</script>`);
        });
        app.get(caminhoResultados, (req, res) => res.type('application/json').write('{"dados":['));
    });

    assert.equal(status, 504);
    assert.equal(dados.code, 'DIARIO_MG_PORTAL_TIMEOUT');
    assert.equal(dados.publicacoes, undefined);
});

test('Diário trata resposta final sem resumo reconhecido como incompleta', async t => {
    const jornal = jornalLocal(() => paginaPesquisa(), { comResumo: false });
    const { status, dados } = await consultarDiario(t, jornal);

    assert.equal(status, 502);
    assert.equal(dados.code, 'DIARIO_MG_PORTAL_CHANGED');
    assert.equal(dados.publicacoes, undefined);
});

test('Diário rejeita a resposta HTML de erro recebida com HTTP 200 enquanto a tela exibe zero', async t => {
    const { status, dados } = await consultarDiario(t, app => {
        app.get('/pesquisa', (req, res) => {
            const { textoPesquisa } = JSON.parse(req.query.dadosPesquisa);
            const provisoria = telaResultado(textoPesquisa, 0, '<p>Nenhum registro encontrado</p>');
            res.send(`<main>${provisoria}</main><script>fetch('${caminhoResultados}?termo=${encodeURIComponent(textoPesquisa)}').then(resposta => resposta.text())</script>`);
        });
        app.get(caminhoResultados, (req, res) => res.send('<html>Falha no serviço de pesquisa</html>'));
    });

    assert.equal(status, 502);
    assert.equal(dados.code, 'DIARIO_MG_PORTAL_UNAVAILABLE');
    assert.equal(dados.publicacoes, undefined);
});

test('Diário rejeita zero confirmado para um período diferente do solicitado', async t => {
    const { status, dados } = await consultarDiario(t, app => {
        app.get('/pesquisa', (req, res) => {
            const { textoPesquisa } = JSON.parse(req.query.dadosPesquisa);
            const outroPeriodo = telaResultado(textoPesquisa, 0, '<p>Nenhum registro encontrado</p>')
                .replace('28/02/2024 até 29/02/2024', '01/01/2020 até 31/01/2020');
            res.send(`<main></main><script>
                fetch('${caminhoResultados}?termo=${encodeURIComponent(textoPesquisa)}')
                    .then(resposta => resposta.json())
                    .then(() => document.querySelector('main').innerHTML = ${JSON.stringify(outroPeriodo)});
            </script>`);
        });
        app.get(caminhoResultados, (req, res) => {
            res.json({ dados: [], paginaAtual: 1, totalDePaginas: 0, totalDeRegistros: 0, erros: [] });
        });
    });

    assert.equal(status, 502);
    assert.equal(dados.code, 'DIARIO_MG_PORTAL_CHANGED');
    assert.equal(dados.publicacoes, undefined);
});

test('Diário espera a busca concluir, reconhece as duas grafias e devolve só referências de páginas', async t => {
    const pesquisas = [];
    const jornal = jornalLocal(termo => {
        const destaque = `<strong class="highlight">${termo}</strong>`;
        const paginaComPlaca = registro('2024-02-28', 38, `CONTEÚDO PRIVADO FICTÍCIO • ${destaque}; outra placa fictícia XYZ9876`);
        if (termo === 'TST1C34') {
            const prefixoDeOutraPlaca = registro('2024-02-29', 77, `${destaque}0`);
            return paginaPesquisa([paginaComPlaca, prefixoDeOutraPlaca]);
        }
        return paginaPesquisa([paginaComPlaca, registro('2024-02-29', 41, destaque)]);
    }, { pesquisas });
    const { status, dados } = await consultarDiario(t, jornal, { ...pedido, placa: 'tst-1c34' });

    assert.equal(status, 200);
    assert.equal(dados.fonte, 'Jornal Minas Gerais');
    assert.equal(dados.parcial, false);
    assert.equal(dados.multas, undefined);
    assert.equal(dados.autos, undefined);
    assert.deepEqual(dados.publicacoes.sort((a, b) => a.pagina - b.pagina), [
        { data: '2024-02-28', caderno: 'Diário do Executivo', pagina: 38 },
        { data: '2024-02-29', caderno: 'Diário do Executivo', pagina: 41 },
    ]);
    assert.doesNotMatch(JSON.stringify(dados), /CONTEÚDO PRIVADO FICTÍCIO|XYZ9876/);
    assert.deepEqual(pesquisas.map(q => q.textoPesquisa).sort(), ['TST-1C34', 'TST1C34']);
    for (const filtros of pesquisas) {
        assert.equal(filtros.dataPublicacaoInicial, pedido.dataInicial);
        assert.equal(filtros.dataPublicacaoFinal, pedido.dataFinal);
        assert.equal(filtros.diarioExecutivo, true);
        assert.equal(filtros.diarioMunicipios, false);
        assert.equal(filtros.diarioTerceiros, false);
        assert.equal(filtros.diarioLegislativo, false);
        assert.equal(filtros.diarioJudiciario, false);
    }
});

test('Diário confirma ausência de publicações no intervalo e mantém o Renavam fora da pesquisa', async t => {
    const pesquisas = [];
    const urls = [];
    const jornal = jornalLocal(() => paginaPesquisa(), { pesquisas, urls });
    const { status, dados } = await consultarDiario(t, jornal, { ...pedido, renavam: '00000000000' });

    assert.equal(status, 200);
    assert.deepEqual(dados.publicacoes, []);
    assert.equal(dados.parcial, false);
    assert.equal(dados.multas, undefined);
    assert.equal(pesquisas.length, 2);
    assert.doesNotMatch(urls.join('\n'), /renavam|00000000000/i);
});

function resultadosPaginados(termo, pagina) {
    const comHifen = termo.includes('-');
    const total = comHifen ? 21 : 41;
    const inicio = (pagina - 1) * 20;
    const destaque = `<strong class="highlight">${termo}</strong>`;
    const dados = Array.from({ length: Math.min(20, total - inicio) }, (_, indice) => {
        const posicao = inicio + indice + 1;
        if (posicao === 21) return registro('2024-02-28', 122, destaque);
        if (posicao === 41) return registro('2024-02-29', 166, destaque);
        return registro('2024-02-28', posicao, destaque + '0');
    });
    return paginaPesquisa(dados, total, pagina);
}

test('Diário percorre em sequência todas as páginas das duas grafias e deduplica as referências', async t => {
    const carregadas = [];
    const jornal = jornalLocal(resultadosPaginados, { carregadas });
    const { status, dados } = await consultarDiario(t, jornal);

    assert.equal(status, 200);
    assert.equal(dados.parcial, false);
    assert.deepEqual(dados.publicacoes.sort((a, b) => a.pagina - b.pagina), [
        { data: '2024-02-28', caderno: 'Diário do Executivo', pagina: 122 },
        { data: '2024-02-29', caderno: 'Diário do Executivo', pagina: 166 },
    ]);
    assert.deepEqual(dados.paginacao.paginasPorGrafia, { TST1C34: 3, 'TST-1C34': 2 });
    assert.deepEqual(carregadas.filter(q => q.termo === 'TST1C34').map(q => q.pagina), [1, 2, 3]);
    assert.deepEqual(carregadas.filter(q => q.termo === 'TST-1C34').map(q => q.pagina), [1, 2]);
});

for (const [caso, alterarPagina] of [
    ['falha HTTP na terceira página', () => 503],
    ['página anterior reapresentada', (termo, pagina) => resultadosPaginados(termo, pagina - 1)],
    ['total de registros muda durante a busca', (termo, pagina) => ({ ...resultadosPaginados(termo, pagina), totalDeRegistros: 42 })],
]) {
    test(`Diário comunica erro se ocorrer ${caso} após uma referência já ter sido encontrada`, async t => {
        const jornal = jornalLocal((termo, pagina) => pagina === 3
            ? alterarPagina(termo, pagina)
            : resultadosPaginados(termo, pagina));
        const { status, dados } = await consultarDiario(t, jornal);

        assert.equal(status, 502);
        assert.equal(dados.publicacoes, undefined);
    });
}

for (const ordem of ['original', 'inversa']) {
    test(`Diário rejeita repetição integral dos cartões em ordem ${ordem} quando o número da página avança`, async t => {
        const jornal = jornalLocal((termo, pagina) => {
            if (termo.includes('-') || pagina !== 2) return resultadosPaginados(termo, pagina);
            const primeira = resultadosPaginados(termo, 1);
            if (ordem === 'inversa') primeira.dados.reverse();
            return { ...primeira, paginaAtual: 2 };
        });
        const { status, dados } = await consultarDiario(t, jornal);

        assert.equal(status, 502);
        assert.equal(dados.publicacoes, undefined);
    });
}

test('Diário confirma o AIT do Detran na página referenciada da edição pública', async t => {
    const { status, dados } = await consultarDiario(t, app => {
        app.get('/pesquisa', (req, res) => {
            const { textoPesquisa } = JSON.parse(req.query.dadosPesquisa);
            const destaque = `<strong class="highlight">${textoPesquisa}</strong>`;
            const card = cartao('29/02/2024', 38, `Edital de notificação para ${destaque}`);
            const provisoria = telaResultado(textoPesquisa, 0, '<p>Nenhum registro encontrado</p>');
            res.send(`<main>${provisoria}</main><script>
                fetch('${caminhoResultados}?termo=${encodeURIComponent(textoPesquisa)}')
                    .then(resposta => resposta.json())
                    .then(json => {
                        const resumo = json.totalDeRegistros === 1
                            ? ${JSON.stringify(telaResultado(textoPesquisa, 1, card))}
                            : ${JSON.stringify(telaResultado(textoPesquisa, 0, '<p>Nenhum registro encontrado</p>'))};
                        setTimeout(() => document.querySelector('main').innerHTML = resumo, 700);
                    });
            </script>`);
        });
        app.get(caminhoResultados, (req, res) => {
            const registros = req.query.termo === 'TST1C34' ? [{
                idJornal: 14892,
                dataPublicacao: '2024-02-29T00:00:00',
                tipoCaderno: 'Diário do Executivo',
                pagina: 38,
                textoResultado: 'Edital de notificação para TST1C34',
            }] : [];
            res.json({ dados: registros, paginaAtual: 1, totalDePaginas: registros.length, totalDeRegistros: registros.length, erros: [] });
        });
        app.get('/edicao-do-dia', (req, res) => res.send(`
            <div data-page-number="38" data-loaded="true"><div class="textLayer">
                <span>Processo 123, AIT nº AF00123456, Veículo Placa: TST1C34, Data/Hora 29/02/2024 10:00, Infração: 165-A CTB, Órgão Autuador: 113100 Pontuação total: 07</span>
            </div></div>
        `));
    });

    assert.equal(status, 200);
    assert.equal(dados.publicacoes.length, 1);
    assert.equal(dados.publicacoes[0].data, '2024-02-29');
    assert.equal(dados.publicacoes[0].pagina, 38);
    const urlEdicao = new URL(dados.publicacoes[0].url);
    assert.equal(urlEdicao.pathname, '/edicao-do-dia');
    const edicao = JSON.parse(urlEdicao.searchParams.get('dados'));
    assert.equal(edicao.idCadernoEdicaoSelecionado, 14892);
    assert.equal(edicao.paginaSelecionada, 38);
    assert.equal(edicao.dataPublicacaoSelecionada.slice(0, 10), '2024-02-29');
    assert.deepEqual(dados.publicacoes[0].aitsDetran, ['AF00123456']);
    assert.doesNotMatch(JSON.stringify(dados), /Processo 123|Pontuação total/);
});
