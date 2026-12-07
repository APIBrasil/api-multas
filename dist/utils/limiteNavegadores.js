"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.usarContextoIsolado = exports.navegadoresPublicos = exports.criarLimitadorNavegadores = void 0;
/** Reserva o orçamento durante todo o ciclo do navegador, inclusive seu fechamento. */
function criarLimitadorNavegadores(limite) {
    if (!Number.isInteger(limite) || limite < 1)
        throw new Error('O limite de navegadores deve ser um inteiro positivo.');
    let ativos = 0;
    const fila = [];
    return {
        async executar(operacao) {
            var _a;
            await new Promise(resolve => {
                const iniciar = () => { ativos++; resolve(); };
                if (ativos < limite)
                    iniciar();
                else
                    fila.push(iniciar);
            });
            try {
                return await operacao();
            }
            finally {
                ativos--;
                // A vaga é reservada para quem já aguardava antes de aceitar uma nova operação.
                (_a = fila.shift()) === null || _a === void 0 ? void 0 : _a();
            }
        },
    };
}
exports.criarLimitadorNavegadores = criarLimitadorNavegadores;
exports.navegadoresPublicos = criarLimitadorNavegadores(2);
async function usarContextoIsolado(abrirNavegador, consultar) {
    const navegador = await abrirNavegador();
    let contexto;
    try {
        contexto = await navegador.newContext();
        return await consultar(contexto);
    }
    finally {
        try {
            await (contexto === null || contexto === void 0 ? void 0 : contexto.close());
        }
        finally {
            await navegador.close();
        }
    }
}
exports.usarContextoIsolado = usarContextoIsolado;
