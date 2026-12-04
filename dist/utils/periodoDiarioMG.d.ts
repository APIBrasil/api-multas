type EntradaPeriodo = {
    dataInicial?: unknown;
    dataFinal?: unknown;
    anoFabricacao?: unknown;
};
type Periodo = {
    dataInicial: string;
    dataFinal: string;
};
export declare function dataValida(valor: unknown): valor is string;
export declare function resolverPeriodoDiario(entrada: EntradaPeriodo, hoje: string): Periodo | undefined;
export {};
