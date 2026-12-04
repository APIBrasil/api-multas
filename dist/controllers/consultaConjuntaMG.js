"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.consultarMultasMG = void 0;
const DERMGController_1 = require("./DERMGController");
const DiarioMGController_1 = require("./DiarioMGController");
const editaisDerMG_1 = require("../utils/editaisDerMG");
const diarioUberlandia_1 = require("../utils/diarioUberlandia");
const situacaoMultaUberlandia_1 = require("../utils/situacaoMultaUberlandia");
const acervoUberlandia_1 = require("../utils/acervoUberlandia");
const diarioMunicipalAMM_1 = require("../utils/diarioMunicipalAMM");
const respostaDebitosMG_1 = require("../utils/respostaDebitosMG");
async function consultarFonte(buscar, descrever) {
    try {
        return await buscar();
    }
    catch (erro) {
        const { code, status } = descrever(erro);
        console.warn('Consulta de multas MG:', code, status);
        return undefined;
    }
}
function consultarDiarios(placa, dataInicial, dataFinal) {
    return Promise.all([
        consultarFonte(() => DiarioMGController_1.diarioMg.scrap(placa, dataInicial, dataFinal), DiarioMGController_1.descreverErroDiarioMG),
        consultarFonte(() => diarioUberlandia_1.diarioUberlandia.consultar(placa), diarioUberlandia_1.descreverErroDiarioUberlandia),
        consultarFonte(() => diarioMunicipalAMM_1.diarioMunicipalAMM.consultar(placa, dataInicial, dataFinal), diarioMunicipalAMM_1.descreverErroDiarioMunicipalAMM),
        consultarFonte(() => acervoUberlandia_1.acervoUberlandia.consultar(placa, dataInicial, dataFinal), acervoUberlandia_1.descreverErroAcervoUberlandia),
    ]);
}
function unirOcorrencias(ocorrencias) {
    var _a, _b;
    const unicas = [];
    const porAuto = new Map();
    for (const ocorrencia of ocorrencias) {
        const { fonte, identificador } = ocorrencia;
        // O número do auto é atribuído pelo órgão. Autos sem órgão identificado podem coincidir.
        if (!fonte || !identificador) {
            unicas.push(ocorrencia);
            continue;
        }
        const nome = fonte.trim().toUpperCase();
        const orgao = /^(?:113200|DER[ /-]+MG)$/.test(nome) ? '113200'
            : /^(?:113100|DETRAN[ /-]+MG)$/.test(nome) ? '113100' : nome;
        const chave = JSON.stringify([orgao, identificador.trim().toUpperCase()]);
        const existente = porAuto.get(chave);
        if (!existente) {
            porAuto.set(chave, ocorrencia);
            unicas.push(ocorrencia);
        }
        else {
            if (((_a = existente.dataHoraMulta) === null || _a === void 0 ? void 0 : _a.length) === 10 && ((_b = ocorrencia.dataHoraMulta) === null || _b === void 0 ? void 0 : _b.startsWith(existente.dataHoraMulta + ' '))) {
                existente.dataHoraMulta = ocorrencia.dataHoraMulta;
            }
            for (const campo of Object.keys(ocorrencia)) {
                if (existente[campo] === null && ocorrencia[campo] !== null) {
                    Object.assign(existente, { [campo]: ocorrencia[campo] });
                }
            }
        }
    }
    return unicas;
}
async function conferirAutosMunicipais(autos, placa, renavam, incluirPagas) {
    if (!renavam)
        return autos;
    const resultado = [...autos];
    const municipais = autos.map((auto, posicao) => ({ auto, posicao }))
        .filter(({ auto }) => auto.fonte === diarioUberlandia_1.fonteSettranUberlandia && auto.identificador);
    for (let i = 0; i < municipais.length; i += 2) {
        await Promise.all(municipais.slice(i, i + 2).map(async ({ auto, posicao }) => {
            try {
                const detalhe = await situacaoMultaUberlandia_1.situacaoMultaUberlandia.consultar(placa, renavam, auto.identificador);
                if (detalhe.situacao === 'paga' && !incluirPagas) {
                    resultado[posicao] = null;
                }
                else {
                    resultado[posicao] = unirOcorrencias([detalhe.ocorrencia, auto])[0];
                }
            }
            catch (_a) {
                // O edital ainda comprova o AIT se o município não disponibilizar sua situação.
                console.warn('Consulta de multas MG: UBERLANDIA_SITUACAO_UNAVAILABLE');
            }
        }));
    }
    return resultado.filter((auto) => auto !== null);
}
async function consultarMultasMG(req, res, consultarDetran, descreverDetran) {
    var _a, _b, _c, _d, _e;
    const consulta = (0, DiarioMGController_1.prepararConsultaDiarioMG)(req.body);
    if (!consulta)
        return res.status(400).json({ code: 'MG_INVALID_INPUT', message: 'Confira a placa, o ano de fabricação e as datas do período.' });
    const { renavam: documento } = req.body;
    if (req.body.incluirPagas !== undefined && typeof req.body.incluirPagas !== 'boolean') {
        return res.status(400).json({ code: 'MG_INVALID_INPUT', message: 'Informe incluirPagas como verdadeiro ou falso.' });
    }
    if (documento !== undefined && (typeof documento !== 'string' || !/^\d{9,11}$/.test(documento))) {
        return res.status(400).json({ code: 'MG_INVALID_INPUT', message: 'Informe o Renavam como texto com 9 a 11 dígitos.' });
    }
    const renavam = documento === null || documento === void 0 ? void 0 : documento.padStart(11, '0');
    const { placa, dataInicial, dataFinal } = consulta;
    const [der, detran, diarios] = await Promise.all([
        renavam ? consultarFonte(() => DERMGController_1.derMg.scrap(placa, renavam), DERMGController_1.descreverErroDerMG) : undefined,
        renavam ? consultarFonte(() => consultarDetran(placa, renavam), descreverDetran) : undefined,
        consultarDiarios(placa, dataInicial, dataFinal),
    ]);
    const [diario, uberlandia, amm, acervo] = diarios;
    const placaAnterior = (0, DERMGController_1.obterPlacaAnteriorConfirmada)(der, placa, renavam);
    const [diarioAnterior, uberlandiaAnterior, ammAnterior, acervoAnterior] = placaAnterior
        ? await consultarDiarios(placaAnterior, dataInicial, dataFinal) : [];
    const editais = (der === null || der === void 0 ? void 0 : der.autos.length) ? undefined : await consultarFonte(() => editaisDerMG_1.editaisDerMG.consultar(placa), editaisDerMG_1.descreverErroEditaisDerMG);
    const publicacoes = [...((_a = diario === null || diario === void 0 ? void 0 : diario.publicacoes) !== null && _a !== void 0 ? _a : []), ...((_b = diarioAnterior === null || diarioAnterior === void 0 ? void 0 : diarioAnterior.publicacoes) !== null && _b !== void 0 ? _b : [])];
    const autos = unirOcorrencias([
        ...(0, respostaDebitosMG_1.ocorrenciasDerMG)((_c = der === null || der === void 0 ? void 0 : der.autos) !== null && _c !== void 0 ? _c : []),
        ...(0, respostaDebitosMG_1.ocorrenciasDetranMG)((_d = detran === null || detran === void 0 ? void 0 : detran.multas) !== null && _d !== void 0 ? _d : []),
        ...(0, respostaDebitosMG_1.ocorrenciasDiarioMG)(publicacoes),
        ...(uberlandia !== null && uberlandia !== void 0 ? uberlandia : []),
        ...(uberlandiaAnterior !== null && uberlandiaAnterior !== void 0 ? uberlandiaAnterior : []),
        ...(acervo !== null && acervo !== void 0 ? acervo : []),
        ...(acervoAnterior !== null && acervoAnterior !== void 0 ? acervoAnterior : []),
        ...(amm !== null && amm !== void 0 ? amm : []),
        ...(ammAnterior !== null && ammAnterior !== void 0 ? ammAnterior : []),
        ...((_e = editais === null || editais === void 0 ? void 0 : editais.ocorrencias) !== null && _e !== void 0 ? _e : []),
    ]);
    const ocorrencias = await conferirAutosMunicipais(autos, placa, renavam, req.body.incluirPagas === true);
    const lista = ocorrencias.length || detran ? ocorrencias : null;
    const data = (0, respostaDebitosMG_1.montarDadosDebitosMG)(placa, renavam !== null && renavam !== void 0 ? renavam : null, lista, publicacoes);
    const temResposta = der || detran || diario || uberlandia || amm || acervo || editais;
    return res.status(temResposta ? 200 : 502).json({ homolog: false, data });
}
exports.consultarMultasMG = consultarMultasMG;
