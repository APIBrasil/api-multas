import path from 'node:path';
import type { EntradaConsultaPublica } from './consultaMultasPublicas';

/** Distingue consultas validadas sem invalidar o período automático a cada virada de dia. */
export type PerfilConsultaPublica = 'publica' | 'nacional';

export function chaveConsultaPublica(entrada: Record<string, unknown>, consulta: EntradaConsultaPublica, perfil: PerfilConsultaPublica = 'publica'): string {
    const periodo = entrada.dataInicial === undefined && entrada.dataFinal === undefined
        ? ['padrao', entrada.anoFabricacao === undefined ? null : Number(entrada.anoFabricacao)]
        : ['explicito', consulta.dataInicial, consulta.dataFinal];
    return JSON.stringify([
        perfil === 'nacional' ? 'consulta-nacional-v1' : 'consulta-publica-v3', consulta.placa, consulta.renavam ?? null, consulta.incluirPagas, periodo,
        process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
        path.resolve(process.env.PDF_STORAGE_DIR || '.cache/relatorios-pdf'),
    ]);
}
