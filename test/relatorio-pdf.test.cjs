const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { gerarRelatorioPdf } = require('../dist/utils/relatorioConsultaPdf');
const { montarDadosDebitosMG } = require('../dist/utils/respostaDebitosMG');

const contexto = {
    geradoEm: new Date('2027-01-01T01:30:00.000Z'), dataInicial: '2022-01-01', dataFinal: '2026-12-31',
    status: 'parcial', fontesConsultadas: ['CET-SANTOS', 'SEF-MG'], fontesIndisponiveis: ['DER_MG_PORTAL_TIMEOUT'],
    fiscal: { status: 'parcial', exercicios: [2026, 2025, 2024, 2023, 2022], consultadoEm: '2027-01-01T01:29:00.000Z' },
};

function dadosConsulta(ocorrencias = null, placa = 'TST1A23', renavam = '00123456789') {
    return {
        dadosDoVeiculo: { chassi: null, placa, renavam, totalDebito: null, totalDebitoConhecido: null },
        debitosDPVAT: { ocorrencia: null, totalDebito: null },
        debitosIPVA: { ocorrencia: null, totalDebito: null, totalDebitoConhecido: null },
        debitosLicenciamento: { ocorrencia: null, totalDebito: null, totalDebitoConhecido: null },
        debitosMultas: { ocorrencia: ocorrencias, quantidade: ocorrencias?.length ?? null, totalDebito: null, totalDebitoConhecido: null },
        outrosDebitos: { ocorrencia: null, totalDebito: null }, restricoes: null,
    };
}

function auto(numero) {
    return {
        identificador: 'AITTESTE' + String(numero).padStart(6, '0'), fonte: 'CET-SANTOS',
        dataHoraMulta: '2026-04-12 14:35', dataVencimento: null, descricao: 'Registro de teste em publicação oficial.',
        local: 'Avenida de teste, 123', uf: 'SP', valor: null, linhaDigitavel: null,
    };
}

async function lerPdf(buffer) {
    assert.ok(Buffer.isBuffer(buffer));
    assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pasta = path.dirname(require.resolve('pdfjs-dist/package.json'));
    const documento = await getDocument({
        data: new Uint8Array(buffer), isEvalSupported: false,
        standardFontDataUrl: path.join(pasta, 'standard_fonts').replace(/\\/g, '/') + '/',
    }).promise;
    try {
        const paginas = [];
        for (let numero = 1; numero <= documento.numPages; numero++) {
            const pagina = await documento.getPage(numero);
            const conteudo = await pagina.getTextContent();
            paginas.push({ itens: conteudo.items.filter(item => 'str' in item), tamanho: pagina.getViewport({ scale: 1 }) });
        }
        return { paginas, texto: paginas.map(pagina => pagina.itens.map(item => item.str).join(' ')).join('\n').replace(/\u00a0/g, ' ') };
    } finally {
        await documento.loadingTask.destroy();
    }
}

/** O PDF precisa transportar os valores recebidos sem transformar subtotal parcial em saldo completo. */
test('gera PDF em memória com subtotal distinto do saldo completo e horários de Brasília', async () => {
    assert.equal(typeof gerarRelatorioPdf, 'function');
    const dados = dadosConsulta();
    dados.dadosDoVeiculo.totalDebitoConhecido = 5752.79;
    dados.debitosIPVA = { ocorrencia: [{ exercicio: 2026, descricao: 'Parcela IPVA 1', valor: 5305.08 }], totalDebito: null, totalDebitoConhecido: 5305.08 };
    dados.debitosLicenciamento = { ocorrencia: [{ exercicio: 2026, descricao: 'Licenciamento', valor: 447.71 }], totalDebito: 447.71, totalDebitoConhecido: 447.71 };
    const { texto } = await lerPdf(await gerarRelatorioPdf(dados, contexto));
    assert.match(texto, /Subtotal conhecido[\s\S]*R\$\s*5\.752,79/);
    assert.match(texto, /Saldo completo[\s\S]*Desconhecido/);
    assert.match(texto, /31\/12\/2026[\s\S]*22:30:00/);
    assert.match(texto, /31\/12\/2026[\s\S]*22:29:00/);
    assert.match(texto, /01\/01\/2022[\s\S]*31\/12\/2026/);
    assert.match(texto, /DER_MG_PORTAL_TIMEOUT/);
    assert.match(texto, /não constitui certidão/i);
});

/** O leitor deve distinguir o valor original do auto da cobrança informada pela fonte, inclusive zero. */
test('exibe subtotal de multas e valores a pagar sem confundir com valor nominal ou saldo nacional', async () => {
    const registros = [
        { ...auto(1), fonte: 'DETRAN-CE', orgaoAutuador: '106100', valor: 130.16, valorAPagar: 104.13 },
        { ...auto(2), fonte: 'DETRAN-CE', orgaoAutuador: '000100', valor: 195.23, valorAPagar: 0 },
        { ...auto(3), valor: 999.99 },
    ];
    const dados = montarDadosDebitosMG('TST1A23', '00123456789', registros, [], {
        exercicios: [2026],
        debitosIPVA: { ocorrencia: null, totalDebito: 10.1 },
        debitosLicenciamento: { ocorrencia: null, totalDebito: 20.2 },
    });
    const { texto } = await lerPdf(await gerarRelatorioPdf(dados, contexto));
    assert.match(texto, /Subtotal conhecido[\s\S]*R\$\s*134,43/);
    assert.match(texto, /Subtotal de multas conhecido:\s*R\$\s*104,13/);
    assert.match(texto, /Saldo exigível completo:\s*Desconhecido/);
    assert.match(texto, /Valor nominal\/publicado:\s*R\$\s*130,16/);
    assert.match(texto, /Valor a pagar informado:\s*R\$\s*104,13/);
    assert.match(texto, /Valor a pagar informado:\s*R\$\s*0,00/);
    assert.equal((texto.match(/Valor a pagar informado:/g) || []).length, 2);
    assert.doesNotMatch(texto, /Subtotal fiscal conhecido|somente valores fiscais/);
});

for (const quantidade of [72, 221]) {
    /** Paginar não pode ocultar os últimos autos nem cortar linhas fora da página. */
    test('preserva todos os ' + quantidade + ' AITs, inclusive o último, com páginas A4 e rodapés completos', async () => {
        const registros = Array.from({ length: quantidade }, (_, i) => quantidade === 221
            ? { ...auto(i + 1), valor: 130.16, valorAPagar: 104.13 } : auto(i + 1));
        const { texto, paginas } = await lerPdf(await gerarRelatorioPdf(dadosConsulta(registros), contexto));
        assert.ok(paginas.length > 2);
        for (let i = 1; i <= quantidade; i++) assert.ok(texto.includes('AITTESTE' + String(i).padStart(6, '0')), 'AIT ' + i);
        if (quantidade === 221) assert.equal((texto.match(/Valor a pagar informado:/g) || []).length, 221);
        for (const [i, pagina] of paginas.entries()) {
            assert.ok(Math.abs(pagina.tamanho.width - 595.28) < 0.1);
            assert.ok(Math.abs(pagina.tamanho.height - 841.89) < 0.1);
            const linhas = pagina.itens.map(item => item.str).join(' ');
            assert.ok(linhas.includes('TST1A23'));
            assert.ok(linhas.includes('Página ' + (i + 1) + ' / ' + paginas.length));
            for (const item of pagina.itens.filter(item => item.str.trim())) {
                assert.ok(item.transform[4] >= 47, 'margem esquerda: ' + item.str);
                assert.ok(item.transform[4] + item.width <= pagina.tamanho.width - 47, 'margem direita: ' + item.str);
                assert.ok(item.transform[5] >= 36, 'texto abaixo do rodapé: ' + item.str);
                assert.ok(item.transform[5] + item.height <= pagina.tamanho.height - 30, 'texto acima da página: ' + item.str);
            }
        }
    });
}

/** Campos extensos devem continuar em novas linhas ou páginas, sem reticências ou perda de caracteres. */
test('preserva descrições, local, AIT e linha digitável longos dentro das margens', async () => {
    const registro = auto(1);
    registro.identificador = 'AITINICIO' + 'X'.repeat(320) + 'AITFIM';
    registro.descricao = 'DESCRICAOINICIO ' + 'Texto integral da ocorrência sem omissão. '.repeat(90) + ' DESCRICAOFIM';
    registro.local = 'LOCALINICIO ' + 'Trecho longo do endereço informado '.repeat(35) + ' LOCALFIM';
    registro.linhaDigitavel = '1234567890'.repeat(85);
    const { texto, paginas } = await lerPdf(await gerarRelatorioPdf(dadosConsulta([registro]), contexto));
    // Cabeçalhos e rodapés repetidos não fazem parte dos campos que continuam na página seguinte.
    const semEspacos = paginas.slice(1).flatMap(pagina => pagina.itens
        .filter(item => item.transform[5] > 80 && item.transform[5] < pagina.tamanho.height - 80)
        .map(item => item.str)).join('').replace(/\s/g, '');
    for (const campo of ['identificador', 'descricao', 'local', 'linhaDigitavel']) {
        assert.ok(semEspacos.includes(registro[campo].replace(/\s/g, '')), campo + ' integral');
    }
    for (const pagina of paginas) {
        for (const item of pagina.itens.filter(item => item.str.trim())) {
            assert.ok(item.transform[4] >= 47, item.str);
            assert.ok(item.transform[4] + item.width <= pagina.tamanho.width - 47, item.str);
            assert.ok(item.transform[5] >= 36, item.str);
        }
    }
});

/** Zero confirmado e dado indisponível têm significados diferentes para quem lê o relatório. */
test('não confunde saldo zero com desconhecido nem apresenta histórico como dívida atual', async () => {
    const desconhecido = await lerPdf(await gerarRelatorioPdf(dadosConsulta(), { ...contexto, status: 'inconclusiva' }));
    assert.match(desconhecido.texto, /Desconhecido/);
    assert.doesNotMatch(desconhecido.texto, /R\$\s*0,00/);
    const dados = dadosConsulta([{ ...auto(1), valor: 195.23 }]);
    dados.debitosIPVA.totalDebito = 0;
    dados.debitosIPVA.totalDebitoConhecido = 0;
    dados.dadosDoVeiculo.totalDebitoConhecido = 0;
    const zerado = await lerPdf(await gerarRelatorioPdf(dados, contexto));
    assert.match(zerado.texto, /R\$\s*0,00/);
    assert.match(zerado.texto, /Desconhecido/);
    assert.match(zerado.texto, /R\$\s*195,23/);
    assert.match(zerado.texto, /não comprovam dívida atual/i);
    assert.doesNotMatch(zerado.texto, /quitado|livre de débitos/i);
});

/** Consultas simultâneas não podem vazar identificação de um veículo para outro. */
test('isola PDFs concorrentes por veículo e não altera os dados recebidos', async () => {
    const primeiro = dadosConsulta([auto(1)], 'TST1A23', '00123456789');
    const segundo = dadosConsulta([auto(2)], 'XYZ9B87', '00987654321');
    const antes = JSON.stringify([primeiro, segundo, contexto]);
    const [a, b] = await Promise.all([gerarRelatorioPdf(primeiro, contexto), gerarRelatorioPdf(segundo, contexto)].map(async pdf => lerPdf(await pdf)));
    assert.match(a.texto, /TST1A23/);
    assert.doesNotMatch(a.texto, /XYZ9B87|00987654321/);
    assert.match(b.texto, /XYZ9B87/);
    assert.doesNotMatch(b.texto, /TST1A23|00123456789/);
    assert.equal(JSON.stringify([primeiro, segundo, contexto]), antes);
});
