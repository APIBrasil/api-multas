import type { Page } from 'playwright-core';

export type ElementoExtrato = {
    innerText: string;
    parentElement: ElementoExtrato | null;
    cells: ArrayLike<ElementoExtrato>;
    rows: ArrayLike<ElementoExtrato>;
    getAttribute(nome: string): string | null;
    closest(seletor: string): ElementoExtrato | null;
    querySelectorAll(seletor: string): ArrayLike<ElementoExtrato>;
};

export interface PaginaExtratoSefMG {
    $eval<T>(seletor: string, ler: (elemento: ElementoExtrato) => T): Promise<T>;
    $$eval<T>(seletor: string, ler: (elementos: ElementoExtrato[], argumento: number) => T, argumento: number): Promise<T>;
    click(seletor: string): Promise<unknown>;
    waitForSelector(seletor: string, opcoes: { visible: true; timeout: number }): Promise<unknown>;
}

export function adaptarPaginaExtratoSefMG(pagina: Page): PaginaExtratoSefMG {
    return {
        $eval: (seletor, ler) => pagina.$eval(seletor, ler),
        $$eval: (seletor, ler, argumento) => pagina.$$eval(seletor, ler, argumento),
        click: seletor => pagina.click(seletor),
        waitForSelector: (seletor, { timeout }) => pagina.waitForSelector(seletor, { state: 'visible', timeout }),
    };
}
