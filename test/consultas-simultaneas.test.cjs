const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { setTimeout: aguardar } = require('node:timers/promises');

const script = resolve(__dirname, '../scripts/consultar-multas.cjs');
const token = 'segredo-apenas-do-teste';
const veiculos = [
    { uf: 'AL', placa: 'AAA1A01', renavam: '00123456789', multasReferencia: 2, observacao: null, consultadaEm: '24/11' },
    { uf: 'MG', placa: 'BBB2B02', renavam: '00012345678', multasReferencia: 1, observacao: 'radar', consultadaEm: '02/12' },
    { uf: 'AP', placa: 'CCC3C03', renavam: '00001234567', multasReferencia: null, observacao: 'débito de multa', consultadaEm: '31/10' },
];

function resposta(quantidade, status = 'parcial') {
    return {
        homolog: false,
        data: { debitosMultas: { quantidade, ocorrencia: quantidade === null ? null : Array.from({ length: quantidade }, () => ({ fonte: 'TESTE' })) }, pdf: `http://localhost/relatorios/${'f'.repeat(48)}.pdf` },
        consulta: { status, coberturaNacionalCompleta: false, fontesConsultadas: ['TESTE'], fontesIndisponiveis: ['FONTE_TESTE_INDISPONIVEL'] },
    };
}

async function executar(t, dados, atender, argumentos = []) {
    const pasta = mkdtempSync(join(tmpdir(), 'api-multas-carga-'));
    t.after(() => rmSync(pasta, { recursive: true, force: true }));
    const arquivo = join(pasta, 'veiculos.json');
    const saida = join(pasta, 'saida');
    writeFileSync(arquivo, JSON.stringify(dados));
    const requisicoes = [];
    const servidor = createServer(async (req, res) => {
        let corpo = '';
        for await (const parte of req) corpo += parte;
        requisicoes.push({ url: req.url, metodo: req.method, token: req.headers.token, corpo: JSON.parse(corpo) });
        await atender(req, res, requisicoes.length);
    });
    servidor.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(() => { servidor.closeAllConnections(); servidor.close(); });
    const processo = spawn(process.execPath, [script, '--arquivo', arquivo, '--saida', saida,
        '--url', `http://127.0.0.1:${servidor.address().port}`, ...argumentos], {
        env: { ...process.env, MULTAS_API_TOKEN: token }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    t.after(() => { if (processo.exitCode === null) processo.kill(); });
    let stdout = '';
    let stderr = '';
    processo.stdout.on('data', parte => { stdout += parte; });
    processo.stderr.on('data', parte => { stderr += parte; });
    const [codigo] = await once(processo, 'close');
    const diretorios = readdirSync(pasta).includes('saida') ? readdirSync(saida) : [];
    const diretorio = diretorios.length ? join(saida, diretorios[0]) : null;
    const resumo = diretorio ? JSON.parse(readFileSync(join(diretorio, 'resumo.json'), 'utf8')) : null;
    return { codigo, stdout, stderr, requisicoes, resumo, diretorio };
}

test('envia o contrato correto em paralelo, respeita o limite e preserva zeros do Renavam', async t => {
    let ativas = 0;
    let pico = 0;
    const resultado = await executar(t, veiculos, async (_req, res, numero) => {
        pico = Math.max(pico, ++ativas);
        await aguardar(80);
        ativas--;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(resposta(numero === 1 ? 2 : 0)));
    }, ['--concorrencia', '2', '--salvar-respostas']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(pico, 2);
    assert.deepEqual(resultado.requisicoes.map(r => r.corpo), veiculos.map(({ placa, renavam }) => ({ placa, renavam })));
    assert.ok(resultado.requisicoes.every(r => r.url === '/multas' && r.metodo === 'POST' && r.token === token));
    assert.equal(resultado.resumo.resumo.total, 3);
    assert.deepEqual(resultado.resumo.resultados.map(r => r.resultado), ['parcial_com_ocorrencias', 'parcial_sem_ocorrencias', 'parcial_sem_ocorrencias']);
    assert.deepEqual(resultado.resumo.resumo.porResultado, { parcial_com_ocorrencias: 1, parcial_sem_ocorrencias: 2 });
    assert.deepEqual(resultado.resumo.resultados.map(r => r.comparacao), ['igual', 'diferente', 'sem_referencia_numerica']);
    assert.equal(resultado.resumo.resultados[1].diferenca, -1);
    assert.deepEqual(resultado.resumo.resultados[0].fontesIndisponiveis, ['FONTE_TESTE_INDISPONIVEL']);
    assert.equal(resultado.resumo.resultados[0].coberturaNacionalCompleta, false);
    const csv = readFileSync(join(resultado.diretorio, 'resumo.csv'), 'utf8');
    assert.match(csv, /00123456789/);
    const linhas = readFileSync(join(resultado.diretorio, 'resultados.ndjson'), 'utf8').trim().split('\n');
    assert.equal(linhas.length, 3);
    assert.ok(!JSON.stringify(resultado.resumo).includes('/relatorios/'));
    assert.ok(!JSON.stringify(resultado.resumo).includes(token));
    assert.ok(!resultado.stdout.includes(token));
    assert.doesNotMatch(resultado.stdout, /\| ok \|/);
    assert.match(resultado.stdout, /referência histórica/);
    assert.match(resultado.stdout, /cobertura parcial/);
    assert.match(resultado.stdout, /não confirma ausência nacional/);
    assert.equal(JSON.parse(readFileSync(join(resultado.diretorio, 'AL-AAA1A01.json'), 'utf8')).data.debitosMultas.quantidade, 2);
});

/** O mesmo lote deve poder exercitar as novas fontes, sem consultar a rota antiga por engano. */
test('opção nacional envia o lote para a nova rota preservando placa e Renavam', async t => {
    const resultado = await executar(t, veiculos.slice(0, 1), async (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        const corpo = resposta(1);
        corpo.data.dadosDoVeiculo = { placa: veiculos[0].placa, renavam: veiculos[0].renavam };
        corpo.consulta.perfil = 'nacional';
        res.end(JSON.stringify(corpo));
    }, ['--nacional']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(resultado.requisicoes[0].url, '/multas/nacional');
    assert.deepEqual(resultado.requisicoes[0].corpo, { placa: veiculos[0].placa, renavam: veiculos[0].renavam });
    assert.equal(resultado.requisicoes[0].token, token);
});

/** Um resultado de outro veículo ou da rota antiga não pode validar o teste nacional. */
test('lote nacional rejeita identidade divergente ou perfil ausente antes de contar sucesso', async t => {
    for (const alteracao of ['placa', 'renavam', 'perfil', 'identidade_ausente']) {
        const resultado = await executar(t, veiculos.slice(0, 1), async (_req, res) => {
            const corpo = resposta(0);
            corpo.data.dadosDoVeiculo = { placa: veiculos[0].placa, renavam: veiculos[0].renavam };
            corpo.consulta.perfil = 'nacional';
            if (alteracao === 'placa') corpo.data.dadosDoVeiculo.placa = 'ERR1A01';
            if (alteracao === 'renavam') corpo.data.dadosDoVeiculo.renavam = '99999999999';
            if (alteracao === 'perfil') delete corpo.consulta.perfil;
            if (alteracao === 'identidade_ausente') delete corpo.data.dadosDoVeiculo;
            res.end(JSON.stringify(corpo));
        }, ['--nacional']);
        assert.equal(resultado.codigo, 1, alteracao);
        assert.equal(resultado.resumo.resultados[0].resultado, 'resposta_invalida');
        assert.equal(resultado.resumo.resultados[0].quantidade, null);
        assert.equal(resultado.resumo.resumo.sucessos, 0);
    }
});

/** Saldo fiscal zero não confirma ausência de multas, e o 502 contratual precisa conservar sua causa. */
test('classifica multas desconhecidas no HTTP 200 e consulta inconclusiva no HTTP 502', async t => {
    const resultado = await executar(t, veiculos.slice(0, 2), async (_req, res, numero) => {
        res.statusCode = numero === 1 ? 200 : 502;
        const corpo = resposta(null, numero === 1 ? 'parcial' : 'inconclusiva');
        corpo.data.debitosIPVA = { totalDebito: 0, ocorrencia: null };
        corpo.consulta.fontesIndisponiveis = ['MG_SEF_VERIFICACAO', 'DER_MG_PORTAL_TIMEOUT'];
        res.end(JSON.stringify(corpo));
    });
    assert.equal(resultado.codigo, 1, resultado.stderr);
    assert.ok(resultado.resumo, 'a execução deve produzir um resumo');
    assert.deepEqual(resultado.resumo.resultados.map(r => r.quantidade), [null, null]);
    assert.deepEqual(resultado.resumo.resultados.map(r => r.comparacao), ['desconhecida', 'desconhecida']);
    assert.deepEqual(resultado.resumo.resultados.map(r => r.resultado), ['parcial_sem_multas_apuradas', 'inconclusiva']);
    assert.equal(resultado.resumo.resultados[1].statusConsulta, 'inconclusiva');
    assert.equal(resultado.resumo.resumo.falhas, 2);
    assert.equal(resultado.resumo.resumo.sucessos, 0);
    assert.deepEqual(resultado.resumo.resumo.porResultado, { parcial_sem_multas_apuradas: 1, inconclusiva: 1 });
    for (const item of resultado.resumo.resultados) {
        assert.match(item.erro, /multas.*desconhecid/i);
        assert.match(item.erro, /MG_SEF_VERIFICACAO/);
        assert.match(item.erro, /DER_MG_PORTAL_TIMEOUT/);
        assert.match(item.erro, /verificação/i);
        assert.match(item.erro, /prazo|tempo/i);
    }
    assert.match(resultado.stdout, /multas desconhecidas/);
    assert.match(resultado.stdout, /MG_SEF_VERIFICACAO/);
    assert.match(resultado.stdout, /DER_MG_PORTAL_TIMEOUT/);
    const csv = readFileSync(join(resultado.diretorio, 'resumo.csv'), 'utf8');
    assert.match(csv, /parcial_sem_multas_apuradas/);
    assert.match(csv, /inconclusiva/);
    assert.match(csv, /MG_SEF_VERIFICACAO/);
    const diario = readFileSync(join(resultado.diretorio, 'resultados.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(diario.sort((a, b) => a.placa.localeCompare(b.placa)), resultado.resumo.resultados);
});

/** Um HTTP de transporte bem-sucedido não transforma uma consulta declaradamente inconclusiva em sucesso. */
test('mantém inconclusiva com HTTP 200 mesmo sem códigos de falha publicados', async t => {
    const resultado = await executar(t, veiculos.slice(0, 1), async (_req, res) => {
        const corpo = resposta(null, 'inconclusiva');
        corpo.consulta.fontesIndisponiveis = [];
        res.end(JSON.stringify(corpo));
    });
    assert.equal(resultado.codigo, 1);
    assert.equal(resultado.resumo.resultados[0].resultado, 'inconclusiva');
    assert.equal(resultado.resumo.resultados[0].quantidade, null);
    assert.match(resultado.resumo.resultados[0].erro, /inconclusiva/i);
    assert.match(resultado.stdout, /inconclusiva/i);
});

test('continua o lote após HTTP inválido, JSON inesperado e timeout sem repetir consultas', async t => {
    const dados = [...veiculos, { ...veiculos[0], placa: 'DDD4D04' }];
    const resultado = await executar(t, dados, async (_req, res, numero) => {
        if (numero === 1) { res.statusCode = 401; res.end('não autorizado'); }
        if (numero === 2) res.end(JSON.stringify({ mensagem: 'formato errado' }));
        if (numero === 3) { res.writeHead(200); res.write('{'); }
        if (numero === 4) res.end(JSON.stringify(resposta(0)));
    }, ['--concorrencia', '1', '--timeout-ms', '300']);
    assert.equal(resultado.codigo, 1, resultado.stderr);
    assert.equal(resultado.requisicoes.length, 4);
    assert.deepEqual(resultado.resumo.resultados.map(r => r.resultado), ['erro_http', 'resposta_invalida', 'timeout', 'parcial_sem_ocorrencias']);
    assert.equal(resultado.resumo.resumo.falhas, 3);
});

test('simulação aplica filtros sem enviar requisição nem gerar relatório de execução', async t => {
    const resultado = await executar(t, veiculos, async (_req, res) => res.end(), ['--simular', '--uf', 'mg', '--placa', 'BBB2B02', '--limite', '1']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(resultado.requisicoes.length, 0);
    assert.equal(resultado.diretorio, null);
    assert.match(resultado.stdout, /BBB2B02/);
    assert.doesNotMatch(resultado.stdout, /AAA1A01/);
});

test('rejeita configuração ou dados inválidos antes de acessar a API', async t => {
    for (const argumentos of [['--concorrencia', '0'], ['--timeout-ms', 'NaN'], ['--uf', 'XX'], ['--limite', '1.5']]) {
        const resultado = await executar(t, veiculos, async (_req, res) => res.end(), argumentos);
        assert.equal(resultado.codigo, 2);
        assert.equal(resultado.requisicoes.length, 0);
    }
    const resultado = await executar(t, [{ ...veiculos[0], renavam: 123456789 }], async (_req, res) => res.end());
    assert.equal(resultado.codigo, 2);
    assert.equal(resultado.requisicoes.length, 0);
});

test('registra redirecionamento HTTP sem seguir o destino nem repassar o token', async t => {
    const resultado = await executar(t, veiculos.slice(0, 1), async (_req, res) => {
        res.writeHead(302, { Location: '/destino-inesperado' });
        res.end();
    });
    assert.equal(resultado.codigo, 1);
    assert.equal(resultado.requisicoes.length, 1);
    assert.equal(resultado.resumo.resultados[0].httpStatus, 302);
    assert.equal(resultado.resumo.resultados[0].resultado, 'erro_http');
});

test('permite cem requisições simultâneas sem aguardar resposta para iniciar o restante', async t => {
    const dados = Array.from({ length: 100 }, (_, i) => ({ ...veiculos[0], placa: 'AAA' + String(i).padStart(4, '0') }));
    const pendentes = [];
    const resultado = await executar(t, dados, async (_req, res) => {
        pendentes.push(res);
        if (pendentes.length === 100) {
            for (const respostaHttp of pendentes) respostaHttp.end(JSON.stringify(resposta(2)));
        }
    }, ['--concorrencia', '100', '--timeout-ms', '10000']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(resultado.requisicoes.length, 100);
    assert.equal(resultado.resumo.resumo.sucessos, 100);
});

test('registra falha de conexão e timeout antes dos headers sem abandonar o próximo veículo', async t => {
    const resultado = await executar(t, veiculos, async (_req, res, numero) => {
        if (numero === 1) res.destroy();
        if (numero === 3) res.end(JSON.stringify(resposta(1)));
    }, ['--concorrencia', '1', '--timeout-ms', '500']);
    assert.equal(resultado.codigo, 1);
    assert.equal(resultado.requisicoes.length, 3);
    assert.deepEqual(resultado.resumo.resultados.map(r => r.resultado), ['erro_rede', 'timeout', 'parcial_com_ocorrencias']);
});

/** Apenas o 502 que representa uma consulta inconclusiva pode ser distinguido de uma falha HTTP genuína. */
test('mantém erro HTTP para 502 não contratual e 503 com corpo de consulta', async t => {
    const resultado = await executar(t, veiculos, async (_req, res, numero) => {
        res.statusCode = numero === 3 ? 503 : 502;
        res.end(numero === 1 ? '<html>Bad gateway</html>' : JSON.stringify(resposta(null, numero === 2 ? 'parcial' : 'inconclusiva')));
    });
    assert.equal(resultado.codigo, 1);
    assert.deepEqual(resultado.resumo.resultados.map(r => r.resultado), ['erro_http', 'erro_http', 'erro_http']);
    assert.deepEqual(resultado.resumo.resultados.map(r => r.httpStatus), [502, 502, 503]);
    assert.equal(resultado.resumo.resumo.falhas, 3);
});
