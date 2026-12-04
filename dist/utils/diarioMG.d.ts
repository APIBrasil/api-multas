export type TrechoDiarioMG = {
    texto: string;
    x: number;
    y: number;
    largura: number;
    altura: number;
};
/** O leitor PDF.js entrega trechos de colunas distintas numa lista contínua. */
export declare function extrairChassisDiarioMG(trechos: readonly TrechoDiarioMG[], placa: string): string[];
/** Extrai apenas o formato de registro individual verificado no Diário MG, sem inferir débitos atuais. */
export declare function extrairAitsDetranMG(texto: string, placa: string): string[];
