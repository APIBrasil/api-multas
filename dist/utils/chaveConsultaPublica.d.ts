import type { EntradaConsultaPublica } from './consultaMultasPublicas';
/** Distingue consultas validadas sem invalidar o período automático a cada virada de dia. */
export declare function chaveConsultaPublica(entrada: Record<string, unknown>, consulta: EntradaConsultaPublica): string;
