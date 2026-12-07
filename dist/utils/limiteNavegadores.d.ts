import type { Browser, BrowserContext } from 'playwright-core';
/** Reserva o orçamento durante todo o ciclo do navegador, inclusive seu fechamento. */
export declare function criarLimitadorNavegadores(limite: number): {
    executar<T>(operacao: () => Promise<T>): Promise<T>;
};
export declare const navegadoresPublicos: {
    executar<T>(operacao: () => Promise<T>): Promise<T>;
};
export declare function usarContextoIsolado<T>(abrirNavegador: () => Promise<Pick<Browser, 'newContext' | 'close'>>, consultar: (contexto: BrowserContext) => Promise<T>): Promise<T>;
