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
function somarValoresConhecidos(valores) {
    const conhecidos = valores.filter((valor) => valor !== null);
    if (!conhecidos.length)
        return null;
    const centavos = conhecidos.reduce((total, valor) => total + Math.round(valor * 100), 0);
    return Number.isSafeInteger(centavos) ? centavos / 100 : null;
}
function incluirTotalConhecido(grupo) {
    var _a, _b, _c;
    // Ocorrências fiscais já representam cobranças confirmadas; um exercício desconhecido não apaga essa soma.
    const totalDebitoConhecido = (_a = grupo.totalDebito) !== null && _a !== void 0 ? _a : somarValoresConhecidos((_c = (_b = grupo.ocorrencia) === null || _b === void 0 ? void 0 : _b.map(item => item.valor)) !== null && _c !== void 0 ? _c : []);
    return { ...grupo, totalDebitoConhecido };
}
function montarDadosDebitosMG(placa, renavam, ocorrencias, publicacoes = [], fiscal = null) {
    var _a, _b, _c, _d;
    const chassis = new Set(publicacoes.flatMap(publicacao => { var _a; return (_a = publicacao.chassis) !== null && _a !== void 0 ? _a : []; }));
    const chassi = chassis.size === 1 ? [...chassis][0] : null;
    const debitosIPVA = incluirTotalConhecido((_a = fiscal === null || fiscal === void 0 ? void 0 : fiscal.debitosIPVA) !== null && _a !== void 0 ? _a : { ocorrencia: null, totalDebito: null });
    const debitosLicenciamento = incluirTotalConhecido((_b = fiscal === null || fiscal === void 0 ? void 0 : fiscal.debitosLicenciamento) !== null && _b !== void 0 ? _b : { ocorrencia: null, totalDebito: null });
    // A orquestração já concilia os autos; valor nominal não comprova cobrança atual.
    const totalMultasConhecido = (ocorrencias === null || ocorrencias === void 0 ? void 0 : ocorrencias.length) === 0 ? 0 :
        somarValoresConhecidos((_c = ocorrencias === null || ocorrencias === void 0 ? void 0 : ocorrencias.map(item => valorInformado(item.valorAPagar))) !== null && _c !== void 0 ? _c : []);
    const totalDebitoConhecido = somarValoresConhecidos([
        debitosIPVA.totalDebitoConhecido, debitosLicenciamento.totalDebitoConhecido, totalMultasConhecido,
    ]);
    return {
        dadosDoVeiculo: { chassi, placa, renavam, totalDebito: null, totalDebitoConhecido },
        debitosDPVAT: { ocorrencia: null, totalDebito: null },
        debitosIPVA,
        debitosLicenciamento,
        debitosMultas: { ocorrencia: ocorrencias, quantidade: (_d = ocorrencias === null || ocorrencias === void 0 ? void 0 : ocorrencias.length) !== null && _d !== void 0 ? _d : null, totalDebito: null, totalDebitoConhecido: totalMultasConhecido },
        outrosDebitos: { ocorrencia: null, totalDebito: null },
        pdf: null,
        restricoes: null,
    };
}
exports.montarDadosDebitosMG = montarDadosDebitosMG;
