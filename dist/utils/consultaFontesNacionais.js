"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fontesNacionais = void 0;
const editaisDerES_1 = require("./editaisDerES");
const editaisGoinfra_1 = require("./editaisGoinfra");
const multasSitBA_1 = require("./multasSitBA");
const multasImmuManaus_1 = require("./multasImmuManaus");
const multasSieSC_1 = require("./multasSieSC");
const diarioBoaVista_1 = require("./diarioBoaVista");
const editaisDerPE_1 = require("./editaisDerPE");
const fontes = [
    {
        fonte: 'DER-ES-EDITAIS', uf: 'ES', tipo: 'edital_historico', inicioAcervo: '2015-05-11',
        cobertura: 'Notificações não recebidas e publicadas pelo DER-ES; não informa situação atual de pagamento.',
        url: 'https://servicos.der.es.gov.br/notificacoesTransito.aspx',
        consultar: entrada => editaisDerES_1.editaisDerES.consultar(entrada.placa, entrada.dataInicial, entrada.dataFinal),
        descreverErro: editaisDerES_1.descreverErroEditaisDerES,
    },
    {
        fonte: 'GOINFRA-EDITAIS', uf: 'GO', tipo: 'edital_historico',
        cobertura: 'Autos associados à placa nos editais da GOINFRA; não informa situação atual de pagamento.',
        url: 'https://multas.goinfra.go.gov.br/',
        consultar: entrada => editaisGoinfra_1.editaisGoinfra.consultar(entrada.placa, entrada.dataInicial, entrada.dataFinal),
        descreverErro: editaisGoinfra_1.descreverErroEditaisGoinfra,
    },
    {
        fonte: 'SIT-BA', uf: 'BA', tipo: 'consulta_orgao',
        cobertura: 'Rodovias estaduais e federais delegadas à SIT-BA. Valida somente o formato Nada Consta; resultados com autos ainda não são interpretados.',
        url: 'http://smt.derba.ba.gov.br:8180/smt/home.action',
        consultar: entrada => multasSitBA_1.multasSitBA.consultar(entrada.placa, entrada.renavam),
        descreverErro: multasSitBA_1.descreverErroMultasSitBA,
    },
    {
        fonte: 'IMMU-MANAUS', uf: 'AM', tipo: 'consulta_orgao',
        cobertura: 'Notificações do IMMU de Manaus com placa e Renavam confirmados. Valor informado não comprova saldo atual; resposta vazia sem identidade não comprova ausência de multas.',
        url: 'https://portalmobilidade.prodam.am.gov.br/',
        consultar: entrada => multasImmuManaus_1.multasImmuManaus.consultar(entrada.placa, entrada.renavam),
        descreverErro: multasImmuManaus_1.descreverErroMultasImmuManaus,
    },
    {
        fonte: 'SIE-SC', uf: 'SC', tipo: 'consulta_orgao',
        cobertura: 'Histórico de autos em rodovias estaduais mantidas pela SIE e patrulhadas pelo CPMR. Não informa valor ou saldo atual; resultado vazio sem identidade não comprova ausência de multas.',
        url: 'https://www.sie.sc.gov.br/gem/consultaAutos.do?method=consulta',
        consultar: entrada => multasSieSC_1.multasSieSC.consultar(entrada.placa, entrada.renavam),
        descreverErro: multasSieSC_1.descreverErroMultasSieSC,
    },
    {
        fonte: 'DOM-BOA-VISTA', uf: 'RR', tipo: 'edital_historico',
        cobertura: 'Autuações municipais em editais reconhecidos do Diário Oficial de Boa Vista. Até três PDFs por período; zero publicações não comprova ausência de multas. Não informa saldo atual.',
        url: 'https://publicacoes.boavista.rr.gov.br/',
        consultar: entrada => diarioBoaVista_1.diarioBoaVista.consultar(entrada.placa, entrada.dataInicial, entrada.dataFinal),
        descreverErro: diarioBoaVista_1.descreverErroDiarioBoaVista,
    },
    {
        fonte: 'DER-PE-EDITAIS', uf: 'PE', tipo: 'edital_historico',
        cobertura: 'Autos em editais de autuação e penalidade do DER-PE, nos anos disponíveis no catálogo. Até três PDFs por período; reduza o intervalo se exceder o limite. Valores nominais não comprovam saldo atual.',
        url: 'https://www.der.pe.gov.br/transito-menu/notificacao-de-autuacao',
        consultar: entrada => editaisDerPE_1.editaisDerPE.consultar(entrada.placa, entrada.dataInicial, entrada.dataFinal),
        descreverErro: editaisDerPE_1.descreverErroEditaisDerPE,
    },
];
async function consultarFonte(fonte, entrada) {
    const { consultar, descreverErro, ...cobertura } = fonte;
    const periodo = fonte.tipo === 'edital_historico'
        ? { periodoPublicacao: { dataInicial: entrada.dataInicial, dataFinal: entrada.dataFinal } } : {};
    try {
        const resultado = await consultar(entrada);
        const resumo = {
            ...cobertura, ...periodo, status: 'consultada', quantidade: resultado.quantidade,
            totalAPagarConhecido: resultado.totalAPagarConhecido,
        };
        return { ocorrencias: resultado.ocorrencias, resumo };
    }
    catch (erro) {
        const { code } = descreverErro(erro);
        const resumo = {
            ...cobertura, ...periodo, status: 'indisponivel', codigo: code,
            quantidade: null, totalAPagarConhecido: null,
        };
        return { ocorrencias: [], resumo };
    }
}
exports.fontesNacionais = {
    async consultar(entrada) {
        const resultados = await Promise.all(fontes.map(fonte => consultarFonte(fonte, entrada)));
        return {
            ocorrencias: resultados.flatMap(resultado => resultado.ocorrencias),
            resultadosPorFonte: resultados.map(resultado => resultado.resumo),
            fontesConsultadas: fontes.map(fonte => fonte.fonte),
            falhas: resultados.flatMap(resultado => resultado.resumo.codigo ? [resultado.resumo.codigo] : []),
        };
    },
};
