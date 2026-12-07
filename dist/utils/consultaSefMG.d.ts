/// <reference types="node" />
import type { Page } from 'playwright-core';
export declare function descreverErroSefMG(erro: unknown): {
    code: string;
    status: number;
    message: string;
};
/** Percorre só o formulário público, inclusive quando a página bloqueia o envio. */
export declare function abrirExtratoSefMG(pagina: Page, renavam: string, endereco: URL, opcoes?: {
    prazo?: number;
}): Promise<void>;
export declare const sefMG: {
    consultar(placa: string, renavam: string): Promise<import("./extratoSefMG").ResultadoFiscalMG>;
};
