const { strict: assert } = require('node:assert');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const { editaisDerMG, descreverErroEditaisDerMG } = require('../dist/utils/editaisDerMG');

const cabecalho = '<table><thead><tr><th>Tipo de Notificação</th><th>Quantidade</th><th>Download</th></tr></thead><tbody>';
const vazio = `${cabecalho}</tbody></table><p>Nenhum resultado encontrado</p>`;
const referencias = `${cabecalho}<tr><td>Autuação</td><td>2</td><td><button class="btn-download" data-publicacao="A">Download PDF</button></td></tr></tbody></table><input id="data_placa" value="TST1C34"><input id="data_data" value="">`;

async function consultar(t, resultado, opcoes = {}) {
    const app = express();
    let enviados = 0;
    app.get('/editais', (req, res) => res.status(opcoes.status || 200).send(`
        ${opcoes.controle || ''}
        <input id="placa" maxlength="7"><input id="data"><button id="pesquisar">Pesquisar</button>
        <div id="resultado"></div>
        <script>
          document.querySelector('#pesquisar').onclick = async () => {
            document.querySelector('#resultado').innerHTML = ${JSON.stringify(vazio)};
            const response = await fetch('/index.php?option=com_ajax&module=buscaMultas&method=pesquisar&format=json', {
              method: 'POST', body: new URLSearchParams({placa:document.querySelector('#placa').value,data:document.querySelector('#data').value})
            });
            const html = await response.text();
            setTimeout(() => { document.querySelector('#resultado').innerHTML = html; }, 150);
          };
        </script>
    `));
    app.post('/index.php', express.urlencoded({ extended: false }), async (req, res) => {
        enviados++;
        assert.deepEqual({ ...req.body }, { placa: 'TST1C34', data: '' });
        await new Promise(resolve => setTimeout(resolve, 200));
        res.status(opcoes.statusPesquisa || 200).send(resultado);
    });
    const servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    t.after(() => new Promise(resolve => servidor.close(resolve)));
    process.env.MG_DER_EDITAIS_URL = `http://127.0.0.1:${servidor.address().port}/editais`;
    try {
        return { dados: await editaisDerMG.consultar('tst-1c34'), enviados };
    } catch (error) {
        return { erro: descreverErroEditaisDerMG(error), enviados };
    }
}

/** Um zero provisório, uma falha HTTP ou um edital sem AIT não pode virar certidão de inexistência de multas. */
test('retorna referências por tipo sem inventar AIT quando o resultado só confirma quantidade', async t => {
    const { dados, enviados } = await consultar(t, referencias);
    assert.equal(enviados, 1);
    assert.deepEqual(dados.publicacoes.map(({ tipo, quantidade }) => ({ tipo, quantidade })), [{ tipo: 'Autuação', quantidade: 2 }]);
    assert.deepEqual(dados.ocorrencias, []);
    assert.equal(dados.aitsConfirmados, false);
    assert.match(dados.cobertura, /15 de junho de 2021/);
    assert.match(dados.publicacoes[0].url, /^https:\/\/der\.mg\.gov\.br\//);
});

test('aceita vazio apenas após resposta final com mensagem explícita e cabeçalhos reconhecidos', async t => {
    const { dados } = await consultar(t, vazio);
    assert.deepEqual(dados.publicacoes, []);
    assert.deepEqual(dados.ocorrencias, []);
});

for (const [nome, resultado, opcoes, code] of [
    ['HTTP da pesquisa', vazio, { statusPesquisa: 502 }, 'DER_MG_EDITAIS_UNAVAILABLE'],
    ['HTML inesperado da pesquisa', '<h1>Serviço indisponível</h1>', {}, 'DER_MG_EDITAIS_CHANGED'],
    ['vazio ambíguo', `${cabecalho}</tbody></table>`, {}, 'DER_MG_EDITAIS_CHANGED'],
    ['placa divergente no resultado', referencias.replace('TST1C34', 'OUT1234'), {}, 'DER_MG_EDITAIS_CHANGED'],
]) {
    test(`não aceita ${nome} como consulta concluída`, async t => {
        const { erro } = await consultar(t, resultado, opcoes);
        assert.equal(erro.status, 502);
        assert.equal(erro.code, code);
    });
}

for (const [controle, html, code] of [
    ['captcha', '<div class="captcha">Confirme que você é humano</div>', 'DER_MG_EDITAIS_CAPTCHA_REQUIRED'],
    ['login', '<input type="password">', 'DER_MG_EDITAIS_LOGIN_REQUIRED'],
]) {
    test(`interrompe antes de enviar placa quando há ${controle}`, async t => {
        const { erro, enviados } = await consultar(t, vazio, { controle: html });
        assert.equal(erro.status, 503);
        assert.equal(erro.code, code);
        assert.equal(enviados, 0);
    });
}
