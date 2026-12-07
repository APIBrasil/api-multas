"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.gerarRelatorioPdf = void 0;
const pdfkit_1 = __importDefault(require("pdfkit"));
const margem = 48;
const cores = { navy: '#112A3A', teal: '#007F79', texto: '#243C49', secundario: '#526976', linha: '#DCE6E8', fundo: '#F1F6F6' };
const desconhecido = 'Desconhecido';
const moeda = (valor) => valor === null ? desconhecido :
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor);
const dataCivil = (valor) => /^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor.slice(8) + '/' + valor.slice(5, 7) + '/' + valor.slice(0, 4) : valor;
const dataOcorrencia = (valor) => dataCivil(valor.slice(0, 10)) + valor.slice(10);
const horarioBrasil = (valor) => new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
}).format(valor);
class RelatorioConsulta {
    constructor(pdf, dados, contexto) {
        this.pdf = pdf;
        this.dados = dados;
        this.contexto = contexto;
        this.y = 0;
        this.secaoAtual = '';
        this.largura = 595.28 - margem * 2;
        this.limiteInferior = 841.89 - 88;
    }
    linhas(texto, largura = this.largura, tamanho = 11, negrito = false) {
        this.pdf.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(tamanho);
        const linhas = [];
        for (const paragrafo of texto.replace(/\r\n/g, '\n').split('\n')) {
            let linha = '';
            for (let palavra of paragrafo.trim().split(/\s+/)) {
                const candidata = linha ? linha + ' ' + palavra : palavra;
                if (this.pdf.widthOfString(candidata) <= largura) {
                    linha = candidata;
                    continue;
                }
                if (linha)
                    linhas.push(linha);
                linha = '';
                // AITs e linhas digitáveis podem não ter espaços; nenhum caractere deve ser descartado.
                while (this.pdf.widthOfString(palavra) > largura) {
                    let inicio = 1;
                    let fim = palavra.length;
                    while (inicio < fim) {
                        const meio = Math.ceil((inicio + fim) / 2);
                        if (this.pdf.widthOfString(palavra.slice(0, meio)) <= largura)
                            inicio = meio;
                        else
                            fim = meio - 1;
                    }
                    linhas.push(palavra.slice(0, inicio));
                    palavra = palavra.slice(inicio);
                }
                linha = palavra;
            }
            linhas.push(linha);
        }
        return linhas;
    }
    texto(texto, x, y, tamanho = 11, negrito = false, cor = cores.texto, largura = this.largura, alinhamento = 'left') {
        this.pdf.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(tamanho).fillColor(cor)
            .text(texto, x, y, { width: largura, align: alinhamento, lineBreak: false });
    }
    pagina() {
        this.pdf.addPage();
        this.texto('RELATÓRIO DE CONSULTA', margem, margem, 9, true, cores.secundario, 220);
        this.pdf.font('Helvetica').fontSize(9).fillColor(cores.secundario)
            .text(this.secaoAtual, margem + 220, margem, { width: this.largura - 220, align: 'right', lineBreak: false });
        this.pdf.moveTo(margem, 73).lineTo(margem + this.largura, 73).lineWidth(0.7).strokeColor(cores.linha).stroke();
        this.y = 96;
    }
    reservar(altura) {
        if (this.y + altura <= this.limiteInferior)
            return false;
        this.pagina();
        return true;
    }
    paragrafo(texto, tamanho = 11, negrito = false, cor = cores.texto, espacoDepois = 10) {
        const alturaLinha = tamanho + 4;
        for (const linha of this.linhas(texto, this.largura, tamanho, negrito)) {
            this.reservar(alturaLinha);
            this.texto(linha, margem, this.y, tamanho, negrito, cor);
            this.y += alturaLinha;
        }
        this.y += espacoDepois;
    }
    secao(numero, titulo) {
        this.secaoAtual = numero + ' / ' + titulo;
        this.reservar(190);
        this.y += 12;
        this.texto(numero, margem, this.y + 4, 12, true, cores.teal, 34);
        this.texto(titulo, margem + 38, this.y, 24, true, cores.navy, this.largura - 38);
        this.y += 43;
    }
    tabela(cabecalhos, larguras, registros, colunaNumerica) {
        const alturaLinha = 14.5;
        const cabecalho = () => {
            this.pdf.rect(margem, this.y, this.largura, 28).fill(cores.navy);
            let x = margem;
            cabecalhos.forEach((rotulo, i) => {
                this.texto(rotulo, x + 8, this.y + 9, 9, true, '#FFFFFF', larguras[i] - 16, i === colunaNumerica ? 'right' : 'left');
                x += larguras[i];
            });
            this.y += 28;
        };
        const alturaPrimeiraLinha = registros.length ? Math.max(...registros[0].map((valor, i) => this.linhas(valor, larguras[i] - 16, 10.5).length)) * alturaLinha + 16 : 0;
        this.reservar(Math.min(28 + alturaPrimeiraLinha, this.limiteInferior - 96));
        cabecalho();
        registros.forEach((registro, indice) => {
            const colunas = registro.map((valor, i) => this.linhas(valor, larguras[i] - 16, 10.5));
            const quantidade = Math.max(...colunas.map(coluna => coluna.length));
            let posicao = 0;
            while (posicao < quantidade) {
                const alturaRestante = (quantidade - posicao) * alturaLinha + 16;
                if (alturaRestante <= this.limiteInferior - 124 && this.reservar(alturaRestante))
                    cabecalho();
                if (this.y + alturaLinha + 16 > this.limiteInferior) {
                    this.pagina();
                    cabecalho();
                }
                const quantidadeNaPagina = Math.min(quantidade - posicao, Math.floor((this.limiteInferior - this.y - 16) / alturaLinha));
                const altura = quantidadeNaPagina * alturaLinha + 16;
                this.pdf.rect(margem, this.y, this.largura, altura).fill(indice % 2 ? '#FFFFFF' : cores.fundo);
                let x = margem;
                colunas.forEach((coluna, i) => {
                    coluna.slice(posicao, posicao + quantidadeNaPagina).forEach((linha, j) => this.texto(linha, x + 8, this.y + 8 + j * alturaLinha, 10.5, false, cores.texto, larguras[i] - 16, i === colunaNumerica ? 'right' : 'left'));
                    x += larguras[i];
                });
                this.y += altura;
                this.pdf.moveTo(margem, this.y).lineTo(margem + this.largura, this.y).lineWidth(0.5).strokeColor(cores.linha).stroke();
                posicao += quantidadeNaPagina;
            }
        });
        this.y += 18;
    }
    capa() {
        var _a;
        this.pdf.addPage();
        this.pdf.rect(0, 0, this.pdf.page.width, this.pdf.page.height).fill(cores.navy);
        this.pdf.moveTo(390, 102).lineTo(547, 102).lineTo(547, 259).lineWidth(1).strokeColor('#42717D').stroke();
        this.pdf.moveTo(411, 123).lineTo(526, 123).lineTo(526, 238).lineWidth(1).strokeColor(cores.teal).stroke();
        this.texto('CONSULTA VEICULAR', margem, 60, 10, true, '#85D2C5');
        this.texto('Relatório de', margem, 147, 35, true, '#FFFFFF');
        this.texto('multas e débitos', margem, 191, 35, true, '#FFFFFF');
        this.texto('FONTES PÚBLICAS · COBERTURA PARCIAL', margem, 261, 9, false, '#B9D1D9');
        this.pdf.moveTo(margem, 316).lineTo(margem + this.largura, 316).lineWidth(0.8).strokeColor('#42717D').stroke();
        this.texto('PLACA', margem, 352, 9, true, '#B9D1D9');
        this.texto(this.dados.dadosDoVeiculo.placa, margem, 380, 54, true, '#FFFFFF');
        this.texto('RENAVAM', margem, 464, 9, true, '#B9D1D9');
        this.texto((_a = this.dados.dadosDoVeiculo.renavam) !== null && _a !== void 0 ? _a : desconhecido, margem, 484, 18, false, '#FFFFFF');
        this.texto('GERADO EM · HORÁRIO DE BRASÍLIA', margem, 543, 9, true, '#B9D1D9');
        this.texto(horarioBrasil(this.contexto.geradoEm), margem, 563, 15, false, '#FFFFFF');
        this.texto(this.contexto.status === 'parcial' ? 'CONSULTA PARCIAL' : 'CONSULTA INCONCLUSIVA', margem, 642, 11, true, '#85D2C5');
        this.texto('Documento informativo. Não constitui certidão.', margem, 676, 10.5, false, '#D0E0E5');
        this.texto('A cobertura nacional completa não foi estabelecida.', margem, 694, 10.5, false, '#D0E0E5');
    }
    resumo() {
        var _a, _b, _c;
        this.pagina();
        this.secao('01', 'Resumo da consulta');
        this.paragrafo('Identificação do veículo', 12, true, cores.navy, 8);
        this.tabela(['PLACA', 'RENAVAM', 'CHASSI'], [130, 165, this.largura - 295], [[
                this.dados.dadosDoVeiculo.placa,
                (_a = this.dados.dadosDoVeiculo.renavam) !== null && _a !== void 0 ? _a : desconhecido,
                (_b = this.dados.dadosDoVeiculo.chassi) !== null && _b !== void 0 ? _b : desconhecido,
            ]]);
        this.reservar(108);
        const largura = (this.largura - 16) / 2;
        const cartoes = [
            ['Subtotal conhecido', this.dados.dadosDoVeiculo.totalDebitoConhecido],
            ['Saldo completo', this.dados.dadosDoVeiculo.totalDebito],
        ];
        cartoes.forEach(([rotulo, valor], i) => {
            const x = margem + i * (largura + 16);
            this.pdf.rect(x, this.y, largura, 84).fill(cores.fundo);
            this.texto(rotulo, x + 14, this.y + 16, 9, true, cores.secundario, largura - 28);
            this.texto(moeda(valor), x + 14, this.y + 38, 20, true, valor === null ? cores.secundario : cores.teal, largura - 28);
        });
        this.y += 100;
        this.paragrafo('O subtotal reúne valores fiscais e valores a pagar de multas conhecidos nas fontes consultadas. Não representa o saldo completo do veículo.', 10.5, false, cores.secundario);
        this.paragrafo('Registros de multas informados: ' + ((_c = this.dados.debitosMultas.quantidade) !== null && _c !== void 0 ? _c : desconhecido) + '. A quantidade recuperada não comprova o total nacional de multas.', 10.5, false, cores.secundario);
        this.paragrafo('Resultado: ' + (this.contexto.status === 'parcial' ? 'parcial' : 'inconclusivo') + '. Campos desconhecidos indicam informação indisponível, e não saldo zero.', 10.5, false, cores.secundario);
    }
    fiscal() {
        var _a;
        this.secao('02', 'IPVA e licenciamento');
        const grupos = [['IPVA', this.dados.debitosIPVA], ['Licenciamento', this.dados.debitosLicenciamento]];
        for (const [nome, grupo] of grupos) {
            this.reservar(125);
            this.paragrafo(nome, 14, true, cores.navy, 7);
            this.paragrafo('Saldo completo: ' + moeda(grupo.totalDebito) + '   |   Subtotal conhecido: ' + moeda(grupo.totalDebitoConhecido), 10.5, false, cores.secundario, 12);
            if ((_a = grupo.ocorrencia) === null || _a === void 0 ? void 0 : _a.length) {
                this.tabela(['EXERCÍCIO', 'DESCRIÇÃO', 'VALOR'], [76, this.largura - 184, 108], grupo.ocorrencia.map(item => [String(item.exercicio), item.descricao, moeda(item.valor)]), 2);
            }
            else
                this.paragrafo('Detalhamento de ocorrências não informado.', 10.5, false, cores.secundario);
        }
        this.paragrafo('Os valores fiscais se limitam aos exercícios disponibilizados pela fonte, descritos na seção 05.', 10.5, false, cores.secundario);
    }
    multas() {
        var _a;
        this.secao('03', 'Multas e publicações');
        this.paragrafo('Publicações e autos históricos não comprovam dívida atual. Valores nominais/publicados não entram no subtotal; somente valores a pagar informados são somados.', 10.5, false, cores.secundario);
        this.paragrafo('Subtotal de multas conhecido: ' + moeda(this.dados.debitosMultas.totalDebitoConhecido), 10.5, true, cores.navy);
        this.paragrafo('Quantidade informada: ' + ((_a = this.dados.debitosMultas.quantidade) !== null && _a !== void 0 ? _a : desconhecido) + '   |   Saldo exigível completo: ' + moeda(this.dados.debitosMultas.totalDebito), 10.5, true, cores.navy);
        const ocorrencias = this.dados.debitosMultas.ocorrencia;
        if (ocorrencias === null) {
            this.paragrafo('Ocorrências: Desconhecido. A consulta não disponibilizou uma lista de multas.', 11, false, cores.secundario);
            return;
        }
        if (!ocorrencias.length) {
            this.paragrafo('A lista retornada não contém ocorrências. Isso não comprova ausência de multas em fontes fora da cobertura consultada.', 11, false, cores.secundario);
            return;
        }
        ocorrencias.forEach((item, indice) => {
            var _a, _b;
            this.reservar(90);
            this.pdf.moveTo(margem, this.y).lineTo(margem + this.largura, this.y).lineWidth(0.6).strokeColor(cores.linha).stroke();
            this.y += 12;
            this.paragrafo(String(indice + 1).padStart(2, '0') + '  /  AIT ' + ((_a = item.identificador) !== null && _a !== void 0 ? _a : desconhecido), 11, true, cores.navy, 4);
            this.paragrafo('Origem: ' + ((_b = item.fonte) !== null && _b !== void 0 ? _b : desconhecido), 10.5, false, cores.teal, 4);
            const datas = [
                item.dataHoraMulta && 'Infração: ' + dataOcorrencia(item.dataHoraMulta),
                item.dataVencimento && 'Vencimento: ' + dataOcorrencia(item.dataVencimento),
                item.valor !== null && 'Valor nominal/publicado: ' + moeda(item.valor),
            ].filter(Boolean);
            if (datas.length)
                this.paragrafo(datas.join('   |   '), 10.5, false, cores.secundario, 4);
            if (typeof item.valorAPagar === 'number' && Number.isFinite(item.valorAPagar) && item.valorAPagar >= 0) {
                this.paragrafo('Valor a pagar informado: ' + moeda(item.valorAPagar), 10.5, true, cores.teal, 4);
            }
            if (item.descricao)
                this.paragrafo(item.descricao, 11, false, cores.texto, 4);
            if (item.local || item.uf)
                this.paragrafo('Local: ' + [item.local, item.uf].filter(Boolean).join(' / '), 10.5, false, cores.secundario, 4);
            if (item.linhaDigitavel)
                this.paragrafo('Linha digitável: ' + item.linhaDigitavel, 10.5, false, cores.secundario, 4);
            this.y += 10;
        });
    }
    outros() {
        this.secao('04', 'Outras informações');
        this.tabela(['INFORMAÇÃO', 'RESULTADO DISPONÍVEL'], [210, this.largura - 210], [
            ['Restrições', desconhecido],
            ['DPVAT', moeda(this.dados.debitosDPVAT.totalDebito)],
            ['Outros débitos', moeda(this.dados.outrosDebitos.totalDebito)],
        ]);
        this.paragrafo('Informação desconhecida não comprova regularidade nem ausência de restrições ou débitos.', 10.5, false, cores.secundario);
    }
    fontes() {
        var _a;
        this.secao('05', 'Fontes e período');
        this.paragrafo('Período pesquisado nos acervos: ' + dataCivil(this.contexto.dataInicial) + ' a ' + dataCivil(this.contexto.dataFinal), 11, true);
        this.paragrafo('Cada fonte possui cobertura própria. O período solicitado não garante disponibilidade integral de registros nesse intervalo.', 10.5, false, cores.secundario);
        this.paragrafo('Fontes consultadas', 12, true, cores.navy, 7);
        this.paragrafo(this.contexto.fontesConsultadas.length ? this.contexto.fontesConsultadas.join(', ') : 'Nenhuma fonte acionada.', 10.5);
        this.paragrafo('Falhas reportadas', 12, true, cores.navy, 7);
        this.paragrafo(this.contexto.fontesIndisponiveis.length ? this.contexto.fontesIndisponiveis.join('\n') : 'Nenhuma falha reportada pelas fontes acionadas.', 10.5, false, cores.secundario);
        this.reservar(105);
        this.paragrafo('Extrato fiscal', 12, true, cores.navy, 7);
        this.paragrafo('Status: ' + this.contexto.fiscal.status, 10.5, false, cores.secundario, 5);
        this.paragrafo('Exercícios: ' + (((_a = this.contexto.fiscal.exercicios) === null || _a === void 0 ? void 0 : _a.length) ? this.contexto.fiscal.exercicios.join(', ') : desconhecido), 10.5, false, cores.secundario, 5);
        const emissao = this.contexto.fiscal.consultadoEm ? new Date(this.contexto.fiscal.consultadoEm) : null;
        this.paragrafo('Emissão fiscal: ' + (emissao && Number.isFinite(emissao.getTime()) ? horarioBrasil(emissao) + ' · Brasília' : desconhecido), 10.5, false, cores.secundario);
        this.paragrafo('Gerado em: ' + horarioBrasil(this.contexto.geradoEm) + ' · Brasília', 10.5, false, cores.secundario);
    }
    gerar() {
        this.capa();
        this.resumo();
        this.fiscal();
        this.multas();
        this.outros();
        this.fontes();
        const paginas = this.pdf.bufferedPageRange();
        for (let pagina = paginas.start; pagina < paginas.start + paginas.count; pagina++) {
            this.pdf.switchToPage(pagina);
            const cor = pagina === 0 ? '#D0E0E5' : cores.secundario;
            this.texto(this.dados.dadosDoVeiculo.placa, margem, this.pdf.page.height - 70, 9, true, cor, 180);
            this.pdf.font('Helvetica').fontSize(9).fillColor(cor).text('Página ' + (pagina + 1) + ' / ' + paginas.count, margem + this.largura - 150, this.pdf.page.height - 70, { width: 150, align: 'right', lineBreak: false });
        }
    }
}
async function gerarRelatorioPdf(dados, contexto) {
    return new Promise((resolve, reject) => {
        const pdf = new pdfkit_1.default({
            size: 'A4', margin: margem, autoFirstPage: false, bufferPages: true,
            info: { Title: 'Consulta veicular - ' + dados.dadosDoVeiculo.placa, Author: 'Relatório de fontes públicas', CreationDate: contexto.geradoEm },
        });
        const partes = [];
        pdf.on('data', parte => partes.push(Buffer.from(parte)));
        pdf.once('error', reject);
        pdf.once('end', () => resolve(Buffer.concat(partes)));
        try {
            new RelatorioConsulta(pdf, dados, contexto).gerar();
            pdf.end();
        }
        catch (erro) {
            pdf.destroy();
            reject(erro);
        }
    });
}
exports.gerarRelatorioPdf = gerarRelatorioPdf;
