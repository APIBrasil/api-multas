"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.extrairAitsDetranMG = exports.extrairChassisDiarioMG = void 0;
function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}
/** O leitor PDF.js entrega trechos de colunas distintas numa lista contínua. */
function extrairChassisDiarioMG(trechos, placa) {
    const consultada = placa.trim().toUpperCase().replace('-', '');
    if (!/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(consultada))
        return [];
    const blocos = [];
    let anterior;
    let margem = 0;
    for (const trecho of trechos) {
        if (!trecho.texto.trim() || trecho.altura <= 0 || trecho.largura <= 0)
            continue;
        const altura = anterior ? Math.min(trecho.altura, anterior.altura) : 0;
        const dy = anterior ? trecho.y - anterior.y : 0;
        const dx = anterior ? trecho.x - (anterior.x + anterior.largura) : 0;
        const mesmaLinha = Math.abs(dy) < altura * 0.35 && dx >= -altura * 0.3 && dx <= altura;
        const linhaSeguinte = dy >= altura * 0.65 && dy <= altura * 1.8 && Math.abs(trecho.x - margem) <= altura * 0.6;
        if (!anterior || !(mesmaLinha || linhaSeguinte)) {
            blocos.push([]);
            margem = trecho.x;
        }
        blocos[blocos.length - 1].push(trecho.texto);
        anterior = trecho;
    }
    const chassis = new Set();
    const registro = /\bPLACA\s*:\s*([A-Z]{3}-?\d[A-Z0-9]\d{2})\s+CHASSI\s*:\s*([A-HJ-NPR-Z0-9]{17})\s+MARCA\s*\/\s*MODELO\s*:/g;
    for (const bloco of blocos) {
        for (const [, publicada, vin] of bloco.join(' ').toUpperCase().matchAll(registro)) {
            if (publicada.replace('-', '') === consultada && !/X{3,}|^(.)\1+$/.test(vin))
                chassis.add(vin);
        }
    }
    return [...chassis];
}
exports.extrairChassisDiarioMG = extrairChassisDiarioMG;
/** Extrai apenas o formato de registro individual verificado no Diário MG, sem inferir débitos atuais. */
function extrairAitsDetranMG(texto, placa) {
    const placaConsultada = normalizar(placa).trim().replace('-', '');
    if (!/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(placaConsultada))
        return [];
    const conteudo = normalizar(texto);
    const autos = new Set();
    // O texto por página pode juntar pessoas e colunas; estes limites impedem herdar o órgão de outro registro.
    const registros = /\bAIT\b([\s\S]*?)(?=\b(?:AIT|CNH|CPF|PROCESSO|ENDERECO|CEP|RUA|AVENIDA|RODOVIA|BAIRRO)\b|$)/g;
    const cabecalho = /^\s*(?:N[º°O.]?\s*)?[:.]?\s*([A-Z]{1,3}-?\d{5,12})\s*,\s*VEICULO\s+PLACA\s*:\s*([A-Z]{3}-?\d[A-Z0-9]\d{2})\s*,\s*DATA\s*\/\s*HORA\b/;
    for (const registro of conteudo.matchAll(registros)) {
        const trecho = registro[1];
        const identificacao = trecho.match(cabecalho);
        if (!identificacao || identificacao[2].replace('-', '') !== placaConsultada)
            continue;
        if ((trecho.match(/\bPLACA\b/g) || []).length !== 1)
            continue;
        const orgaos = [...trecho.matchAll(/\bORGAO\s+AUTUADOR\b/g)];
        if (orgaos.length !== 1)
            continue;
        const posicaoOrgao = orgaos[0].index;
        const infracao = trecho.slice(identificacao[0].length, posicaoOrgao);
        if (!/\bINFRACAO\s*:/.test(infracao))
            continue;
        if (/\b(?:AV|R|ROD)\.|\b(?:NOME|CONDUTOR|PROPRIETARIO)\s*:|\.{3}|…/.test(infracao))
            continue;
        const encerramento = trecho.slice(posicaoOrgao + orgaos[0][0].length);
        if (!/^\s*:\s*113100\s*[,;.–-]?\s+PONTUACAO\s+TOTAL\s*:\s*\d+\b/.test(encerramento))
            continue;
        autos.add(identificacao[1]);
    }
    return [...autos];
}
exports.extrairAitsDetranMG = extrairAitsDetranMG;
