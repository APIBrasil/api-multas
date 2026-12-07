export type RespostaCache = {
    status: number;
    corpo: unknown;
};
export type ReplayConsulta = {
    resposta: RespostaCache;
    origem: 'MISS' | 'HIT' | 'COALESCED' | 'BYPASS';
    criadoEm: number | null;
    expiraEm: number | null;
};
type OpcoesCache = {
    diretorio?: () => string;
    agora?: () => number;
    validar?: (resposta: RespostaCache) => Promise<boolean>;
};
export declare function criarCacheConsultas(opcoes?: OpcoesCache): {
    consultar(chave: string, buscar: () => Promise<RespostaCache>): Promise<ReplayConsulta>;
};
export {};
