import type { Browser, BrowserContext } from 'playwright-core';

/** Reserva o orçamento durante todo o ciclo do navegador, inclusive seu fechamento. */
export function criarLimitadorNavegadores(limite: number) {
    if (!Number.isInteger(limite) || limite < 1) throw new Error('O limite de navegadores deve ser um inteiro positivo.');
    let ativos = 0;
    const fila: (() => void)[] = [];

    return {
        async executar<T>(operacao: () => Promise<T>): Promise<T> {
            await new Promise<void>(resolve => {
                const iniciar = () => { ativos++; resolve(); };
                if (ativos < limite) iniciar();
                else fila.push(iniciar);
            });
            try {
                return await operacao();
            } finally {
                ativos--;
                // A vaga é reservada para quem já aguardava antes de aceitar uma nova operação.
                fila.shift()?.();
            }
        },
    };
}

export const navegadoresPublicos = criarLimitadorNavegadores(2);

export async function usarContextoIsolado<T>(
    abrirNavegador: () => Promise<Pick<Browser, 'newContext' | 'close'>>,
    consultar: (contexto: BrowserContext) => Promise<T>,
): Promise<T> {
    const navegador = await abrirNavegador();
    let contexto: BrowserContext | undefined;
    try {
        contexto = await navegador.newContext();
        return await consultar(contexto);
    } finally {
        try {
            await contexto?.close();
        } finally {
            await navegador.close();
        }
    }
}
