"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.consultarMultasNacionais = exports.consultarMultasPublicas = exports.prepararConsultaMultasPublicas = exports.ErroRelatorioPdf = void 0;
const DERMGController_1 = require("../controllers/DERMGController");
const DiarioMGController_1 = require("../controllers/DiarioMGController");
const MGController_1 = require("../controllers/MGController");
const editaisDerMG_1 = require("./editaisDerMG");
const diarioUberlandia_1 = require("./diarioUberlandia");
const situacaoMultaUberlandia_1 = require("./situacaoMultaUberlandia");
const acervoUberlandia_1 = require("./acervoUberlandia");
const diarioMunicipalAMM_1 = require("./diarioMunicipalAMM");
const editaisSantos_1 = require("./editaisSantos");
const multasDetranCE_1 = require("./multasDetranCE");
const consultaFontesNacionais_1 = require("./consultaFontesNacionais");
const consultaFiscalMG_1 = require("./consultaFiscalMG");
const relatorioConsultaPdf_1 = require("./relatorioConsultaPdf");
const armazenamentoRelatoriosPdf_1 = require("./armazenamentoRelatoriosPdf");
const respostaDebitosMG_1 = require("./respostaDebitosMG");
class ErroRelatorioPdf extends Error {
    constructor() {
        super('Não foi possível gerar o relatório PDF. Tente novamente.');
        this.code = 'PDF_GENERATION_FAILED';
    }
}
exports.ErroRelatorioPdf = ErroRelatorioPdf;
function prepararConsultaMultasPublicas(entrada, exigirRenavam = false) {
    const periodo = (0, DiarioMGController_1.prepararConsultaDiarioMG)(entrada);
    if (!periodo)
        return { mensagem: 'Confira a placa, o ano de fabricação e as datas do período.' };
    const { renavam, incluirPagas, fonte } = entrada;
    if (incluirPagas !== undefined && typeof incluirPagas !== 'boolean') {
        return { mensagem: 'Informe incluirPagas como verdadeiro ou falso.' };
    }
    if ((exigirRenavam || renavam !== undefined) && (typeof renavam !== 'string' || !/^\d{9,11}$/.test(renavam))) {
        return { mensagem: 'Informe o Renavam como texto com 9 a 11 dígitos.' };
    }
    if (fonte !== undefined && fonte !== 'todas')
        return { mensagem: 'A consulta pública reúne as fontes disponíveis; use fonte="todas" ou omita esse campo.' };
    return { consulta: { ...periodo, renavam: typeof renavam === 'string' ? renavam.padStart(11, '0') : undefined, incluirPagas: incluirPagas === true } };
}
exports.prepararConsultaMultasPublicas = prepararConsultaMultasPublicas;
async function consultarFonte(fonte, buscar, descrever, diagnostico) {
    diagnostico.fontesConsultadas.add(fonte);
    try {
        return await buscar();
    }
    catch (erro) {
        const { code, status } = descrever(erro);
        diagnostico.falhas.add(code);
        console.warn('Consulta de multas públicas:', code, status);
        return undefined;
    }
}
function consultarDiarios(placa, dataInicial, dataFinal, diagnostico) {
    return Promise.all([
        consultarFonte('DIARIO-MG', () => DiarioMGController_1.diarioMg.scrap(placa, dataInicial, dataFinal), DiarioMGController_1.descreverErroDiarioMG, diagnostico),
        consultarFonte('UBERLANDIA-DIARIO', () => diarioUberlandia_1.diarioUberlandia.consultar(placa), diarioUberlandia_1.descreverErroDiarioUberlandia, diagnostico),
        consultarFonte('AMM-MG', () => diarioMunicipalAMM_1.diarioMunicipalAMM.consultar(placa, dataInicial, dataFinal), diarioMunicipalAMM_1.descreverErroDiarioMunicipalAMM, diagnostico),
        consultarFonte('UBERLANDIA-ACERVO', () => acervoUberlandia_1.acervoUberlandia.consultar(placa, dataInicial, dataFinal), acervoUberlandia_1.descreverErroAcervoUberlandia, diagnostico),
        consultarFonte('CET-SANTOS', () => editaisSantos_1.editaisSantos.consultar(placa, dataInicial, dataFinal), editaisSantos_1.descreverErroEditaisSantos, diagnostico),
    ]);
}
// Prefeitura de Uberlândia: Portaria Senatran 354/2022, Anexo V, p. 90.
// https://www.gov.br/transportes/pt-br/assuntos/transito/arquivos-senatran/portarias/2022/Portaria3542022AnexoN.pdf
const orgaoSettranUberlandia = '254030';
function identificarOrgaoAutuador(ocorrencia) {
    var _a;
    const informado = ocorrencia.orgaoAutuador;
    if (informado && /^\d{1,6}$/.test(informado))
        return informado.padStart(6, '0');
    const nome = (_a = ocorrencia.fonte) === null || _a === void 0 ? void 0 : _a.trim().toUpperCase();
    if (/^(?:113200|DER[ /-]+MG)$/.test(nome !== null && nome !== void 0 ? nome : ''))
        return '113200';
    if (/^(?:113100|DETRAN[ /-]+MG)$/.test(nome !== null && nome !== void 0 ? nome : ''))
        return '113100';
    if (nome === diarioUberlandia_1.fonteSettranUberlandia.toUpperCase())
        return orgaoSettranUberlandia;
    return nome;
}
function unirOcorrencias(ocorrencias) {
    var _a, _b;
    const unicas = [];
    const porAuto = new Map();
    const saldosDivergentes = new Set();
    for (const ocorrencia of ocorrencias) {
        const { fonte, identificador } = ocorrencia;
        // O número do auto é atribuído pelo órgão. Autos sem órgão identificado podem coincidir.
        if (!fonte || !identificador) {
            unicas.push(ocorrencia);
            continue;
        }
        const orgao = identificarOrgaoAutuador(ocorrencia);
        const chave = JSON.stringify([orgao, identificador.trim().toUpperCase()]);
        const existente = porAuto.get(chave);
        if (!existente) {
            porAuto.set(chave, ocorrencia);
            unicas.push(ocorrencia);
        }
        else {
            if (existente.valorAPagar != null && ocorrencia.valorAPagar != null && existente.valorAPagar !== ocorrencia.valorAPagar) {
                // Um auto com valores atuais divergentes não tem saldo conciliado para entrar na soma.
                saldosDivergentes.add(chave);
                existente.valorAPagar = null;
            }
            if (((_a = existente.dataHoraMulta) === null || _a === void 0 ? void 0 : _a.length) === 10 && ((_b = ocorrencia.dataHoraMulta) === null || _b === void 0 ? void 0 : _b.startsWith(existente.dataHoraMulta + ' '))) {
                existente.dataHoraMulta = ocorrencia.dataHoraMulta;
            }
            for (const campo of Object.keys(ocorrencia)) {
                if (campo === 'valorAPagar' && saldosDivergentes.has(chave))
                    continue;
                if (existente[campo] == null && ocorrencia[campo] != null) {
                    Object.assign(existente, { [campo]: ocorrencia[campo] });
                }
            }
        }
    }
    return unicas;
}
async function conferirAutosMunicipais(autos, placa, renavam, incluirPagas, diagnostico) {
    if (!renavam)
        return autos;
    const resultado = [...autos];
    const municipais = autos.map((auto, posicao) => ({ auto, posicao }))
        .filter(({ auto }) => identificarOrgaoAutuador(auto) === orgaoSettranUberlandia && auto.identificador);
    for (let i = 0; i < municipais.length; i += 2) {
        await Promise.all(municipais.slice(i, i + 2).map(async ({ auto, posicao }) => {
            diagnostico.fontesConsultadas.add('UBERLANDIA-SITUACAO');
            try {
                const detalhe = await situacaoMultaUberlandia_1.situacaoMultaUberlandia.consultar(placa, renavam, auto.identificador);
                if (detalhe.situacao === 'paga' && !incluirPagas) {
                    resultado[posicao] = null;
                }
                else {
                    const conciliada = unirOcorrencias([detalhe.ocorrencia, auto])[0];
                    // O histórico pago não pode herdar de outra fonte uma cobrança contraditória.
                    resultado[posicao] = detalhe.situacao === 'paga' ? { ...conciliada, valorAPagar: null } : conciliada;
                }
            }
            catch (_a) {
                // O edital ainda comprova o AIT se o município não disponibilizar sua situação.
                diagnostico.falhas.add('UBERLANDIA_SITUACAO_UNAVAILABLE');
                console.warn('Consulta de multas públicas: UBERLANDIA_SITUACAO_UNAVAILABLE');
            }
        }));
    }
    return resultado.filter((auto) => auto !== null);
}
async function consultarMultasPublicas(entrada, consultarDetran = (placa, renavam) => MGController_1.mg.scrap(placa, renavam), descreverDetran = MGController_1.descreverErroDetranMG, perfil = 'publica') {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
    const { placa, renavam, dataInicial, dataFinal, incluirPagas } = entrada;
    const diagnostico = { falhas: new Set(), fontesConsultadas: new Set() };
    const consultarFiscal = () => {
        if (renavam)
            diagnostico.fontesConsultadas.add('SEF-MG');
        return (0, consultaFiscalMG_1.consultarFiscalMG)(placa, renavam);
    };
    const [der, detran, diarios, consultaFiscal, ceara, nacionais] = await Promise.all([
        renavam ? consultarFonte('DER-MG', () => DERMGController_1.derMg.scrap(placa, renavam), DERMGController_1.descreverErroDerMG, diagnostico) : undefined,
        renavam && perfil === 'publica' ? consultarFonte('DETRAN-MG', () => consultarDetran(placa, renavam), descreverDetran, diagnostico) : undefined,
        consultarDiarios(placa, dataInicial, dataFinal, diagnostico),
        consultarFiscal(),
        renavam ? consultarFonte('DETRAN-CE', () => multasDetranCE_1.multasDetranCE.consultar(placa, renavam), multasDetranCE_1.descreverErroMultasDetranCE, diagnostico) : undefined,
        perfil === 'nacional' ? consultaFontesNacionais_1.fontesNacionais.consultar(entrada) : undefined,
    ]);
    for (const fonte of (_a = nacionais === null || nacionais === void 0 ? void 0 : nacionais.fontesConsultadas) !== null && _a !== void 0 ? _a : [])
        diagnostico.fontesConsultadas.add(fonte);
    for (const falha of (_b = nacionais === null || nacionais === void 0 ? void 0 : nacionais.falhas) !== null && _b !== void 0 ? _b : [])
        diagnostico.falhas.add(falha);
    const [diario, uberlandia, amm, acervo, santos] = diarios;
    const placaAnterior = (0, DERMGController_1.obterPlacaAnteriorConfirmada)(der, placa, renavam);
    const [diarioAnterior, uberlandiaAnterior, ammAnterior, acervoAnterior, santosAnterior] = placaAnterior
        ? await consultarDiarios(placaAnterior, dataInicial, dataFinal, diagnostico) : [];
    const editais = (der === null || der === void 0 ? void 0 : der.autos.length) ? undefined : await consultarFonte('DER-MG-EDITAIS', () => editaisDerMG_1.editaisDerMG.consultar(placa), editaisDerMG_1.descreverErroEditaisDerMG, diagnostico);
    const publicacoes = [...((_c = diario === null || diario === void 0 ? void 0 : diario.publicacoes) !== null && _c !== void 0 ? _c : []), ...((_d = diarioAnterior === null || diarioAnterior === void 0 ? void 0 : diarioAnterior.publicacoes) !== null && _d !== void 0 ? _d : [])];
    const autos = unirOcorrencias([
        ...((_e = ceara === null || ceara === void 0 ? void 0 : ceara.ocorrencias) !== null && _e !== void 0 ? _e : []),
        ...((_f = nacionais === null || nacionais === void 0 ? void 0 : nacionais.ocorrencias) !== null && _f !== void 0 ? _f : []),
        ...(0, respostaDebitosMG_1.ocorrenciasDerMG)((_g = der === null || der === void 0 ? void 0 : der.autos) !== null && _g !== void 0 ? _g : []),
        ...(0, respostaDebitosMG_1.ocorrenciasDetranMG)((_h = detran === null || detran === void 0 ? void 0 : detran.multas) !== null && _h !== void 0 ? _h : []),
        ...(0, respostaDebitosMG_1.ocorrenciasDiarioMG)(publicacoes),
        ...(uberlandia !== null && uberlandia !== void 0 ? uberlandia : []),
        ...(uberlandiaAnterior !== null && uberlandiaAnterior !== void 0 ? uberlandiaAnterior : []),
        ...(acervo !== null && acervo !== void 0 ? acervo : []),
        ...(acervoAnterior !== null && acervoAnterior !== void 0 ? acervoAnterior : []),
        ...(amm !== null && amm !== void 0 ? amm : []),
        ...(ammAnterior !== null && ammAnterior !== void 0 ? ammAnterior : []),
        ...(santos !== null && santos !== void 0 ? santos : []),
        ...(santosAnterior !== null && santosAnterior !== void 0 ? santosAnterior : []),
        ...((_j = editais === null || editais === void 0 ? void 0 : editais.ocorrencias) !== null && _j !== void 0 ? _j : []),
    ]);
    const ocorrencias = await conferirAutosMunicipais(autos, placa, renavam, incluirPagas, diagnostico);
    const lista = ocorrencias.length || detran ? ocorrencias : null;
    // A ausência no CE é restrita a essa fonte; sozinha não resolve a consulta agregada.
    const resultadosPorFonte = [...(ceara ? [{
                fonte: ceara.fonte, quantidade: ceara.quantidade,
                totalAPagarConhecido: ceara.totalAPagarConhecido, abrangencia: 'fonte_consultada',
            }] : []), ...((_k = nacionais === null || nacionais === void 0 ? void 0 : nacionais.resultadosPorFonte) !== null && _k !== void 0 ? _k : [])];
    const fiscal = (0, consultaFiscalMG_1.validarValidadeFiscal)(consultaFiscal);
    const data = (0, respostaDebitosMG_1.montarDadosDebitosMG)(placa, renavam !== null && renavam !== void 0 ? renavam : null, lista, publicacoes, fiscal.resultado);
    // Buscas vazias em acervos parciais não confirmam a ausência de débitos do veículo.
    const temDados = lista !== null || data.dadosDoVeiculo.chassi !== null ||
        [data.debitosIPVA, data.debitosLicenciamento].some(debito => { var _a, _b; return debito.totalDebito !== null || ((_b = (_a = debito.ocorrencia) === null || _a === void 0 ? void 0 : _a.length) !== null && _b !== void 0 ? _b : 0) > 0; });
    if (fiscal.status.startsWith('MG_SEF_'))
        diagnostico.falhas.add(fiscal.status);
    const fontesConsultadas = [...diagnostico.fontesConsultadas].sort();
    let pdf;
    try {
        const arquivo = await (0, relatorioConsultaPdf_1.gerarRelatorioPdf)(data, {
            geradoEm: new Date(), dataInicial, dataFinal,
            status: temDados ? 'parcial' : 'inconclusiva',
            fontesConsultadas, fontesIndisponiveis: [...diagnostico.falhas].sort(),
            fiscal: {
                status: fiscal.status,
                exercicios: (_l = fiscal.resultado) === null || _l === void 0 ? void 0 : _l.exercicios,
                consultadoEm: (_o = (_m = fiscal.resultado) === null || _m === void 0 ? void 0 : _m.consultadoEm) !== null && _o !== void 0 ? _o : undefined,
            },
        });
        pdf = await (0, armazenamentoRelatoriosPdf_1.publicarRelatorioPdf)(arquivo);
    }
    catch (_p) {
        // Falha do relatório é do servidor, não uma indisponibilidade de fonte nem uma consulta bem-sucedida sem PDF.
        throw new ErroRelatorioPdf();
    }
    return {
        data: { ...data, pdf },
        fiscal, falhas: diagnostico.falhas, temDados, fontesConsultadas, resultadosPorFonte,
    };
}
exports.consultarMultasPublicas = consultarMultasPublicas;
function consultarMultasNacionais(entrada) {
    return consultarMultasPublicas(entrada, undefined, undefined, 'nacional');
}
exports.consultarMultasNacionais = consultarMultasNacionais;
