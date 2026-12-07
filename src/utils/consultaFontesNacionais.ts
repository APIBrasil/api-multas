import { editaisDerES, descreverErroEditaisDerES } from './editaisDerES';
import { editaisGoinfra, descreverErroEditaisGoinfra } from './editaisGoinfra';
import { multasSitBA, descreverErroMultasSitBA } from './multasSitBA';
import { multasImmuManaus, descreverErroMultasImmuManaus } from './multasImmuManaus';
import { multasSieSC, descreverErroMultasSieSC } from './multasSieSC';
import { diarioBoaVista, descreverErroDiarioBoaVista } from './diarioBoaVista';
import { editaisDerPE, descreverErroEditaisDerPE } from './editaisDerPE';
import type { EntradaConsultaPublica, DescreverErro } from './consultaMultasPublicas';
import type { OcorrenciaMulta } from './respostaDebitosMG';

type ResultadoFonte = { ocorrencias: OcorrenciaMulta[]; quantidade: number; totalAPagarConhecido: number | null };
type FonteNacional = {
    fonte: string;
    uf: string;
    tipo: 'edital_historico' | 'consulta_orgao';
    cobertura: string;
    url: string;
    inicioAcervo?: string;
    consultar: (entrada: EntradaConsultaPublica) => Promise<ResultadoFonte>;
    descreverErro: DescreverErro;
};
export type ResumoFonteNacional = Omit<FonteNacional, 'consultar' | 'descreverErro'> & {
    status: 'consultada' | 'indisponivel';
    quantidade: number | null;
    totalAPagarConhecido: number | null;
    codigo?: string;
    periodoPublicacao?: { dataInicial: string; dataFinal: string };
};

const fontes: FonteNacional[] = [
    {
        fonte: 'DER-ES-EDITAIS', uf: 'ES', tipo: 'edital_historico', inicioAcervo: '2015-05-11',
        cobertura: 'Notificações não recebidas e publicadas pelo DER-ES; não informa situação atual de pagamento.',
        url: 'https://servicos.der.es.gov.br/notificacoesTransito.aspx',
        consultar: entrada => editaisDerES.consultar(entrada.placa, entrada.dataInicial, entrada.dataFinal),
        descreverErro: descreverErroEditaisDerES,
    },
    {
        fonte: 'GOINFRA-EDITAIS', uf: 'GO', tipo: 'edital_historico',
        cobertura: 'Autos associados à placa nos editais da GOINFRA; não informa situação atual de pagamento.',
        url: 'https://multas.goinfra.go.gov.br/',
        consultar: entrada => editaisGoinfra.consultar(entrada.placa, entrada.dataInicial, entrada.dataFinal),
        descreverErro: descreverErroEditaisGoinfra,
    },
    {
        fonte: 'SIT-BA', uf: 'BA', tipo: 'consulta_orgao',
        cobertura: 'Rodovias estaduais e federais delegadas à SIT-BA. Valida somente o formato Nada Consta; resultados com autos ainda não são interpretados.',
        url: 'http://smt.derba.ba.gov.br:8180/smt/home.action',
        consultar: entrada => multasSitBA.consultar(entrada.placa, entrada.renavam!),
        descreverErro: descreverErroMultasSitBA,
    },
    {
        fonte: 'IMMU-MANAUS', uf: 'AM', tipo: 'consulta_orgao',
        cobertura: 'Notificações do IMMU de Manaus com placa e Renavam confirmados. Valor informado não comprova saldo atual; resposta vazia sem identidade não comprova ausência de multas.',
        url: 'https://portalmobilidade.prodam.am.gov.br/',
        consultar: entrada => multasImmuManaus.consultar(entrada.placa, entrada.renavam!),
        descreverErro: descreverErroMultasImmuManaus,
    },
    {
        fonte: 'SIE-SC', uf: 'SC', tipo: 'consulta_orgao',
        cobertura: 'Histórico de autos em rodovias estaduais mantidas pela SIE e patrulhadas pelo CPMR. Não informa valor ou saldo atual; resultado vazio sem identidade não comprova ausência de multas.',
        url: 'https://www.sie.sc.gov.br/gem/consultaAutos.do?method=consulta',
        consultar: entrada => multasSieSC.consultar(entrada.placa, entrada.renavam!),
        descreverErro: descreverErroMultasSieSC,
    },
    {
        fonte: 'DOM-BOA-VISTA', uf: 'RR', tipo: 'edital_historico',
        cobertura: 'Autuações municipais em editais reconhecidos do Diário Oficial de Boa Vista. Até três PDFs por período; zero publicações não comprova ausência de multas. Não informa saldo atual.',
        url: 'https://publicacoes.boavista.rr.gov.br/',
        consultar: entrada => diarioBoaVista.consultar(entrada.placa, entrada.dataInicial, entrada.dataFinal),
        descreverErro: descreverErroDiarioBoaVista,
    },
    {
        fonte: 'DER-PE-EDITAIS', uf: 'PE', tipo: 'edital_historico',
        cobertura: 'Autos em editais de autuação e penalidade do DER-PE, nos anos disponíveis no catálogo. Até três PDFs por período; reduza o intervalo se exceder o limite. Valores nominais não comprovam saldo atual.',
        url: 'https://www.der.pe.gov.br/transito-menu/notificacao-de-autuacao',
        consultar: entrada => editaisDerPE.consultar(entrada.placa, entrada.dataInicial, entrada.dataFinal),
        descreverErro: descreverErroEditaisDerPE,
    },
];

async function consultarFonte(fonte: FonteNacional, entrada: EntradaConsultaPublica) {
    const { consultar, descreverErro, ...cobertura } = fonte;
    const periodo = fonte.tipo === 'edital_historico'
        ? { periodoPublicacao: { dataInicial: entrada.dataInicial, dataFinal: entrada.dataFinal } } : {};
    try {
        const resultado = await consultar(entrada);
        const resumo: ResumoFonteNacional = {
            ...cobertura, ...periodo, status: 'consultada', quantidade: resultado.quantidade,
            totalAPagarConhecido: resultado.totalAPagarConhecido,
        };
        return { ocorrencias: resultado.ocorrencias, resumo };
    } catch (erro) {
        const { code } = descreverErro(erro);
        const resumo: ResumoFonteNacional = {
            ...cobertura, ...periodo, status: 'indisponivel', codigo: code,
            quantidade: null, totalAPagarConhecido: null,
        };
        return { ocorrencias: [], resumo };
    }
}

export const fontesNacionais = {
    async consultar(entrada: EntradaConsultaPublica) {
        const resultados = await Promise.all(fontes.map(fonte => consultarFonte(fonte, entrada)));
        return {
            ocorrencias: resultados.flatMap(resultado => resultado.ocorrencias),
            resultadosPorFonte: resultados.map(resultado => resultado.resumo),
            fontesConsultadas: fontes.map(fonte => fonte.fonte),
            falhas: resultados.flatMap(resultado => resultado.resumo.codigo ? [resultado.resumo.codigo] : []),
        };
    },
};
