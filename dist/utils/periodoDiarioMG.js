"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolverPeriodoDiario = exports.dataValida = void 0;
const anosDoPeriodoPadrao = 10;
function dataValida(valor) {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor))
        return false;
    const data = new Date(valor + 'T00:00:00.000Z');
    return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === valor;
}
exports.dataValida = dataValida;
function inicioDoPeriodoPadrao(hoje) {
    const [ano, mes, dia] = hoje.split('-').map(Number);
    const anoInicial = ano - anosDoPeriodoPadrao;
    const ultimoDia = new Date(Date.UTC(anoInicial, mes, 0)).getUTCDate();
    return `${anoInicial}-${String(mes).padStart(2, '0')}-${String(Math.min(dia, ultimoDia)).padStart(2, '0')}`;
}
function resolverPeriodoDiario(entrada, hoje) {
    if (!dataValida(hoje))
        return undefined;
    const periodoPadrao = entrada.dataInicial === undefined && entrada.dataFinal === undefined;
    const inicio = periodoPadrao ? inicioDoPeriodoPadrao(hoje) : entrada.dataInicial;
    const dataFinal = periodoPadrao ? hoje : entrada.dataFinal;
    if (!dataValida(inicio) || !dataValida(dataFinal) || inicio > dataFinal)
        return undefined;
    let dataInicial = inicio;
    if (entrada.anoFabricacao !== undefined) {
        const valor = entrada.anoFabricacao;
        if (typeof valor !== 'number' && (typeof valor !== 'string' || !/^\d{4}$/.test(valor)))
            return undefined;
        const anoFabricacao = Number(valor);
        if (!Number.isInteger(anoFabricacao) || anoFabricacao < 1000 || anoFabricacao > Number(hoje.slice(0, 4)))
            return undefined;
        const inicioDaFabricacao = `${anoFabricacao}-01-01`;
        if (dataFinal < inicioDaFabricacao)
            return undefined;
        if (dataInicial < inicioDaFabricacao)
            dataInicial = inicioDaFabricacao;
    }
    return { dataInicial, dataFinal };
}
exports.resolverPeriodoDiario = resolverPeriodoDiario;
