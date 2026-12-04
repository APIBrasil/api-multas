import { OcorrenciaMulta } from './respostaDebitosMG';
type Publicacao = {
    tipo: string;
    quantidade: number;
    url: string;
};
export declare function descreverErroEditaisDerMG(error: unknown): {
    status: number;
    code: string;
    message: string;
    service_url?: string;
};
declare class EditaisDerMG {
    consultar(entrada: string): Promise<{
        fonte: string;
        cobertura: string;
        publicacoes: Publicacao[];
        ocorrencias: OcorrenciaMulta[];
        aitsConfirmados: boolean;
    }>;
}
export declare const editaisDerMG: EditaisDerMG;
export {};
