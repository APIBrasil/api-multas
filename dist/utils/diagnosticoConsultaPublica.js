"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.descreverResultadoConsulta = void 0;
function descreverResultadoConsulta(quantidadeMultas, temDados) {
    if (!temDados)
        return {
            codigo: 'CONSULTA_INCONCLUSIVA',
            situacaoMultas: 'nao_apuradas',
            mensagem: 'Não foi possível apurar débitos ou multas nas fontes consultadas. Confira as fontes indisponíveis; a cobertura nacional está incompleta.',
        };
    if (quantidadeMultas === null)
        return {
            codigo: 'MULTAS_NAO_APURADAS',
            situacaoMultas: 'nao_apuradas',
            mensagem: 'Foram encontrados dados do veículo ou fiscais, mas as multas permanecem desconhecidas. A cobertura nacional está incompleta.',
        };
    if (quantidadeMultas === 0)
        return {
            codigo: 'CONSULTA_PARCIAL',
            situacaoMultas: 'sem_ocorrencias_nas_fontes',
            mensagem: 'Uma fonte de extrato confirmou uma lista vazia no seu escopo. Isso não comprova ausência nacional de multas.',
        };
    return {
        codigo: 'CONSULTA_PARCIAL',
        situacaoMultas: 'ocorrencias_encontradas',
        mensagem: 'Foram encontradas ocorrências nas fontes consultadas. A quantidade não representa o total nacional nem confirma que todos os autos estejam em aberto.',
    };
}
exports.descreverResultadoConsulta = descreverResultadoConsulta;
