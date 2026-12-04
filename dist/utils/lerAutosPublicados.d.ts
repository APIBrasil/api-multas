import { Browser } from 'puppeteer';
type Referencia = {
    url?: string;
    pagina: number;
};
type Leitura = {
    aitsDetran?: string[];
    chassis?: string[];
};
export declare function lerAutosPublicados<T extends Referencia>(browser: Browser, referencias: T[], placa: string): Promise<(T & Leitura)[]>;
export {};
