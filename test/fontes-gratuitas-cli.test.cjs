const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const script = resolve(__dirname, '../scripts/inspecionar-fontes-gratuitas.cjs');

async function preparar(t) {
    const pasta = mkdtempSync(join(tmpdir(), 'fontes-gratuitas-'));
    t.after(() => rmSync(pasta, { recursive: true, force: true }));
    const pedidos = [];
    const documento = { bytesEnviados: 0, encerrado: false };
    const servidor = createServer((req, res) => {
        pedidos.push({ metodo: req.method, url: req.url, headers: req.headers });
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        if (req.url === '/indice') return res.end('<a href="/documentos/edital.pdf">Autuação 1</a><a href="/documentos/edital.pdf#page=2">Mesmo PDF</a><a href="javascript:alert(1)">Não seguir</a>');
        if (req.url === '/indice-download') return res.end('<a href="/relatorio_geral/123/download?download=1">Baixar edital</a><a href="/relatorio_geral/123/download?download=1#page=2">Mesmo arquivo</a><a href="/arquivos/456">Visualizar</a><a href="/arquivos/789" download>Autuação</a><a href="/pagina/2">Próxima página</a><a href="javascript:alert(1)">Download</a>');
        if (req.url === '/redirect-pdf') { res.writeHead(302, { Location: '/documentos/edital.pdf' }); return res.end(); }
        if (req.url === '/arquivo-sem-extensao') {
            res.setHeader('Content-Type', 'application/pdf');
            res.flushHeaders();
            const envio = setInterval(() => { documento.bytesEnviados += 65536; res.write(Buffer.alloc(65536)); }, 25);
            res.on('close', () => { clearInterval(envio); documento.encerrado = true; });
            return;
        }
        if (req.url === '/desafio') return res.end('<div class="g-recaptcha"></div>Confirme que você é humano');
        if (req.url === '/erro') { res.statusCode = 503; return res.end('Indisponível'); }
        if (req.url === '/grande') return res.end('x'.repeat(3 * 1024 * 1024));
        if (req.url === '/grande-chunked') { res.write('x'.repeat(1024 * 1024)); res.write('x'.repeat(1024 * 1024)); return res.end('x'.repeat(1024 * 1024)); }
        if (req.url === '/json-valido') { res.setHeader('Content-Type', 'application/json'); return res.end('{"documentos":[]}'); }
        if (req.url === '/json-invalido') { res.setHeader('Content-Type', 'application/json'); return res.end('<html>Erro do portal</html>'); }
        if (req.url === '/login') return res.end('<form><input type="password"></form>');
        res.statusCode = 404;
        res.end('Não encontrado');
    });
    servidor.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(() => { servidor.closeAllConnections(); servidor.close(); });
    const base = `http://127.0.0.1:${servidor.address().port}`;
    const fontes = [
        ['teste-indice', 'AL', '/indice', 'automatico_sem_credencial'],
        ['teste-desafio', 'PE', '/desafio', 'automatico_sem_credencial'],
        ['teste-erro', 'BR', '/erro', 'automatico_sem_credencial'],
        ['teste-pdf', 'MG', '/documentos/edital.pdf', 'automatico_sem_credencial'],
        ['teste-manual', 'SE', '/nao-consultar', 'captcha'],
        ['teste-grande', 'GO', '/grande', 'automatico_sem_credencial'],
        ['teste-login', 'SP', '/login', 'automatico_sem_credencial'],
        ['teste-download', 'AL', '/indice-download', 'automatico_sem_credencial'],
        ['teste-redirect-pdf', 'AL', '/redirect-pdf', 'automatico_sem_credencial'],
        ['teste-arquivo', 'AL', '/arquivo-sem-extensao', 'automatico_sem_credencial'],
        ['teste-chunked', 'GO', '/grande-chunked', 'automatico_sem_credencial'],
        ['teste-json-valido', 'BR', '/json-valido', 'automatico_sem_credencial'],
        ['teste-json-invalido', 'BR', '/json-invalido', 'automatico_sem_credencial'],
    ].map(([id, uf, caminho, acesso]) => ({ id, uf, orgao: id, url: base + caminho, acesso, integrada: false }));
    const arquivo = join(pasta, 'catalogo.json');
    writeFileSync(arquivo, JSON.stringify({ versao: 1, fontes }));
    return { pedidos, arquivo, base, documento };
}

async function executar(arquivo, argumentos = []) {
    const processo = spawn(process.execPath, [script, '--arquivo', arquivo, ...argumentos], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    processo.stdout.on('data', parte => { stdout += parte; });
    processo.stderr.on('data', parte => { stderr += parte; });
    const [codigo] = await once(processo, 'close');
    return { codigo, stderr, corpo: codigo === 0 ? JSON.parse(stdout) : null };
}

/** Listar o catálogo não pode iniciar consultas externas ou depender de credenciais. */
test('lista e filtra as fontes offline por UF sem acessar a rede', async t => {
    const { arquivo, pedidos } = await preparar(t);
    const resultado = await executar(arquivo, ['--uf', 'AL,PE']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(resultado.corpo.modo, 'catalogo');
    assert.deepEqual(resultado.corpo.fontes.map(f => f.id), ['teste-indice', 'teste-desafio', 'teste-download', 'teste-redirect-pdf', 'teste-arquivo']);
    assert.equal(pedidos.length, 0);
});

/** Descobrir um link não valida o parser nem autoriza download indiscriminado do acervo. */
test('descobre PDFs com um GET e preserva o limite da evidência', async t => {
    const { arquivo, pedidos, base } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'teste-indice', '--verificar']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(resultado.corpo.resultados[0].status, 'links_encontrados');
    assert.deepEqual(resultado.corpo.resultados[0].linksPdf, [{ url: base + '/documentos/edital.pdf', titulo: 'Autuação 1' }]);
    assert.equal(resultado.corpo.resultados[0].consultaVeicularValidada, false);
    assert.equal(pedidos.length, 1);
    assert.equal(pedidos[0].metodo, 'GET');
    assert.equal(pedidos[0].headers.authorization, undefined);
});

/** CAPTCHA, autenticação e falha HTTP não podem virar confirmação de fonte operacional. */
test('registra desafios, autenticação e falhas de acesso sem tentar contorná-los', async t => {
    const { arquivo, pedidos } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'teste-desafio,teste-erro,teste-login', '--verificar']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.deepEqual(resultado.corpo.resultados.map(r => r.status), ['desafio_observado', 'erro_http', 'autenticacao_observada']);
    assert.equal(resultado.corpo.resultados[1].httpStatus, 503);
    assert.equal(pedidos.length, 3);
    assert.ok(resultado.corpo.resultados.every(r => r.consultaVeicularValidada === false));
});

test('preserva documentos diretos e fontes manuais sem baixar ou consultar', async t => {
    const { arquivo, pedidos } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'teste-pdf,teste-manual', '--verificar']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.deepEqual(resultado.corpo.resultados.map(r => r.status), ['documento_direto_nao_baixado', 'acesso_nao_automatico']);
    assert.equal(pedidos.length, 0);
});

test('limita o tamanho da resposta sem carregar um acervo inteiro', async t => {
    const { arquivo } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'teste-grande', '--verificar']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(resultado.corpo.resultados[0].status, 'falha_de_acesso');
    assert.equal(resultado.corpo.resultados[0].codigo, 'ERR_BAD_RESPONSE');
});

test('rejeita seletores desconhecidos sem consultar fontes por engano', async t => {
    const { arquivo, pedidos } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'inexistente', '--verificar']);
    assert.equal(resultado.codigo, 2);
    assert.match(resultado.stderr, /ID desconhecido/);
    assert.equal(pedidos.length, 0);
});

/** Links de download sem extensão são candidatos, sem alegar que o conteúdo é PDF. */
test('descobre links de documento sem extensão e não os trata como PDF confirmado', async t => {
    const { arquivo, pedidos, base } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'teste-download', '--verificar']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    const fonte = resultado.corpo.resultados[0];
    assert.equal(fonte.status, 'links_encontrados');
    assert.deepEqual(fonte.linksPdf, []);
    assert.deepEqual(fonte.linksDocumentosCandidatos, [
        { url: base + '/relatorio_geral/123/download?download=1', titulo: 'Baixar edital' },
        { url: base + '/arquivos/456', titulo: 'Visualizar' },
        { url: base + '/arquivos/789', titulo: 'Autuação' },
    ]);
    assert.equal(fonte.consultaVeicularValidada, false);
    assert.equal(pedidos.length, 1);
});

/** A inspeção do índice não deve iniciar download de PDF indicado por redirect. */
test('interrompe redirecionamento para PDF antes do GET do documento', async t => {
    const { arquivo, pedidos } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'teste-redirect-pdf', '--verificar']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(resultado.corpo.resultados[0].status, 'documento_redirecionado_nao_baixado');
    assert.deepEqual(pedidos.map(pedido => pedido.url), ['/redirect-pdf']);
});

test('fecha resposta PDF sem extensão pelos cabeçalhos sem consumir todo o corpo', async t => {
    const { arquivo, documento } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'teste-arquivo', '--verificar']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(resultado.corpo.resultados[0].status, 'conteudo_nao_interpretado');
    assert.equal(resultado.corpo.resultados[0].contentType, 'application/pdf');
    assert.equal(documento.encerrado, true);
    assert.ok(documento.bytesEnviados < 2 * 1024 * 1024, `PDF recebeu ${documento.bytesEnviados} bytes antes de encerrar.`);
});

test('limita também resposta chunked sem Content-Length', async t => {
    const { arquivo } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'teste-chunked', '--verificar']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.equal(resultado.corpo.resultados[0].status, 'falha_de_acesso');
    assert.equal(resultado.corpo.resultados[0].codigo, 'ERR_BAD_RESPONSE');
});

test('valida o corpo JSON antes de afirmar que o JSON está acessível', async t => {
    const { arquivo } = await preparar(t);
    const resultado = await executar(arquivo, ['--id', 'teste-json-valido,teste-json-invalido', '--verificar']);
    assert.equal(resultado.codigo, 0, resultado.stderr);
    assert.deepEqual(resultado.corpo.resultados.map(fonte => fonte.status), ['json_acessivel', 'falha_de_acesso']);
    assert.equal(resultado.corpo.resultados[1].codigo, 'ERR_BAD_RESPONSE');
});
