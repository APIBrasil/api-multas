"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.montarDadosDebitosMG = exports.ocorrenciasDiarioMG = exports.ocorrenciasDetranMG = exports.ocorrenciasDerMG = exports.dataInformada = void 0;
const periodoDiarioMG_1 = require("./periodoDiarioMG");
function texto(valor) {
    return typeof valor === 'string' && valor.trim() ? valor.trim() : null;
}
function valorInformado(valor) {
    return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 ? valor : null;
}
function ufInformada(valor) {
    var _a;
    const uf = (_a = texto(valor)) === null || _a === void 0 ? void 0 : _a.toUpperCase();
    return uf && /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(uf) ? uf : null;
}
function dataInformada(valor) {
    const data = texto(valor);
    if (!data)
        return null;
    const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ]((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(data);
    const brasileira = /^(\d{2})\/(\d{2})\/(\d{4})(?:[, ]+((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d)?)?$/.exec(data);
    const normalizada = (iso === null || iso === void 0 ? void 0 : iso[1]) || (brasileira ? `${brasileira[3]}-${brasileira[2]}-${brasileira[1]}` : null);
    if (!normalizada || !(0, periodoDiarioMG_1.dataValida)(normalizada))
        return null;
    const hora = (iso === null || iso === void 0 ? void 0 : iso[2]) || (brasileira === null || brasileira === void 0 ? void 0 : brasileira[4]);
    return hora ? `${normalizada} ${hora}` : normalizada;
}
exports.dataInformada = dataInformada;
function ocorrencia(fonte) {
    return {
        dataHoraMulta: null, dataVencimento: null, descricao: null, fonte,
        identificador: null, linhaDigitavel: null, local: null, uf: null, valor: null,
    };
}
function ocorrenciasDerMG(autos) {
    return autos.map(auto => ({
        ...ocorrencia('DER-MG'),
        dataHoraMulta: dataInformada(auto.data_infracao),
        descricao: texto(auto.descricao),
        identificador: texto(auto.numero_auto),
        local: texto(auto.local),
        uf: ufInformada(auto.uf),
        valor: valorInformado(auto.valor),
    }));
}
exports.ocorrenciasDerMG = ocorrenciasDerMG;
function ocorrenciasDetranMG(multas) {
    // O extrato atual expõe processo e sequência, sem identificar explicitamente o AIT.
    return multas.map(multa => ({
        ...ocorrencia('DETRAN-MG'),
        descricao: texto(multa.descricao),
        local: texto(multa.local),
        uf: ufInformada(multa.uf),
        valor: valorInformado(multa.valor),
    }));
}
exports.ocorrenciasDetranMG = ocorrenciasDetranMG;
function ocorrenciasDiarioMG(publicacoes) {
    const ocorrencias = new Map();
    for (const publicacao of publicacoes) {
        for (const ait of publicacao.aitsDetran || []) {
            const identificador = texto(ait);
            if (!identificador)
                continue;
            const chave = identificador.toUpperCase();
            if (!ocorrencias.has(chave))
                ocorrencias.set(chave, { ...ocorrencia('DETRAN-MG'), identificador });
        }
    }
    return [...ocorrencias.values()];
}
exports.ocorrenciasDiarioMG = ocorrenciasDiarioMG;
function montarDadosDebitosMG(placa, renavam, ocorrencias, publicacoes = []) {
    var _a;
    const chassis = new Set(publicacoes.flatMap(publicacao => { var _a; return (_a = publicacao.chassis) !== null && _a !== void 0 ? _a : []; }));
    const chassi = chassis.size === 1 ? [...chassis][0] : null;
    return {
        dadosDoVeiculo: { chassi, placa, renavam, totalDebito: null },
        debitosDPVAT: { ocorrencia: null, totalDebito: null },
        debitosIPVA: { ocorrencia: null, totalDebito: null },
        debitosLicenciamento: { ocorrencia: null, totalDebito: null },
        debitosMultas: { ocorrencia: ocorrencias, quantidade: (_a = ocorrencias === null || ocorrencias === void 0 ? void 0 : ocorrencias.length) !== null && _a !== void 0 ? _a : null, totalDebito: null },
        outrosDebitos: { ocorrencia: null, totalDebito: null },
        pdf: null,
        restricoes: null,
    };
}
exports.montarDadosDebitosMG = montarDadosDebitosMG;
