/// <reference types="node" />
export declare function publicarRelatorioPdf(arquivo: Buffer): Promise<string>;
export declare function relatorioPdfDisponivel(id: string): Promise<boolean>;
export declare function lerRelatorioPdf(id: string): Promise<Buffer | null>;
