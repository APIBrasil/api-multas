import { descreverErroSefMG, sefMG } from './consultaSefMG';
import type { ResultadoFiscalMG } from './extratoSefMG';

const validadeMs = 60 * 60 * 1000;
const limiteVeiculos = 128;

type StatusFiscalMG = 'ok' | 'parcial' | 'cache' | 'renavam_necessario' |
    'MG_SEF_VERIFICACAO' | 'MG_SEF_INDISPONIVEL' | 'MG_SEF_EXTRATO_INVALIDO' | 'MG_SEF_EXTRATO_EXPIRADO';

export type RespostaFiscalMG = { resultado: ResultadoFiscalMG | null; status: StatusFiscalMG };

export function validarValidadeFiscal(resposta: RespostaFiscalMG, agora = Date.now()): RespostaFiscalMG {
    const { resultado } = resposta;
    if (!resultado) return resposta;
    if (resultado.consultadoEm === null) {
        if (resposta.status === 'cache') return { resultado: null, status: 'MG_SEF_EXTRATO_INVALIDO' };
        return { resultado, status: 'parcial' };
    }
    const idade = agora - Date.parse(resultado.consultadoEm);
    if (!Number.isFinite(idade)) return { resultado: null, status: 'MG_SEF_EXTRATO_INVALIDO' };
    if (idade < 0 || idade >= validadeMs) return { resultado: null, status: 'MG_SEF_EXTRATO_EXPIRADO' };
    return resposta;
}

export function criarConsultaFiscalMG(
    consultar: typeof sefMG.consultar = (placa, renavam) => sefMG.consultar(placa, renavam),
    agora = Date.now,
) {
    const cache = new Map<string, ResultadoFiscalMG>();
    const emAndamento = new Map<string, Promise<RespostaFiscalMG>>();

    async function consultarFonte(placa: string, renavam: string, chave: string): Promise<RespostaFiscalMG> {
        let extrato: ResultadoFiscalMG;
        try {
            extrato = await consultar(placa, renavam);
        } catch (erro) {
            const { code } = descreverErroSefMG(erro);
            if (code !== 'MG_SEF_INDISPONIVEL' && code !== 'MG_SEF_VERIFICACAO') {
                cache.delete(chave);
                return { resultado: null, status: 'MG_SEF_EXTRATO_INVALIDO' };
            }
            const anterior = cache.get(chave);
            if (anterior) {
                const resposta = validarValidadeFiscal({ resultado: anterior, status: 'cache' }, agora());
                if (resposta.resultado) return { resultado: structuredClone(anterior), status: 'cache' };
                cache.delete(chave);
            }
            return { resultado: null, status: code };
        }

        cache.delete(chave);
        const completo = extrato.debitosIPVA.totalDebito !== null && extrato.debitosLicenciamento.totalDebito !== null;
        const resposta = validarValidadeFiscal({ resultado: extrato, status: completo ? 'ok' : 'parcial' }, agora());
        if (resposta.status === 'ok') {
            if (cache.size >= limiteVeiculos) cache.delete(cache.keys().next().value);
            cache.set(chave, structuredClone(extrato));
        }
        return resposta;
    }

    return async (placa: string, renavam?: string): Promise<RespostaFiscalMG> => {
        if (!renavam) return { resultado: null, status: 'renavam_necessario' };
        const chave = JSON.stringify([placa, renavam]);
        const pendente = emAndamento.get(chave);
        if (pendente) return pendente;
        const consulta = consultarFonte(placa, renavam, chave);
        emAndamento.set(chave, consulta);
        try {
            return await consulta;
        } finally {
            emAndamento.delete(chave);
        }
    };
}

export const consultarFiscalMG = criarConsultaFiscalMG();
