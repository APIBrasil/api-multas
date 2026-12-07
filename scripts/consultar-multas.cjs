const { readFileSync, writeFileSync, appendFileSync, mkdirSync, mkdtempSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { parseArgs } = require('node:util');
const axios = require('axios');

const raiz = resolve(__dirname, '..');
const ufs = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
const timeoutPadraoMs = 15 * 60 * 1000;
const ajuda = `Consulta simultânea de multas — POST /multas ou /multas/nacional

Uso: npm run consultar:multas -- [opções]

  --concorrencia N      Requisições em andamento (padrão: 3; use 100 para todo o lote)
  --timeout-ms N        Prazo por requisição, incluindo o corpo (padrão: 900000)
  --url URL             Base da API (MULTAS_API_URL ou http://localhost:PORT)
  --nacional            Usar /multas/nacional com as fontes públicas alternativas
  --uf AL,MG            Filtrar UFs
  --placa QTT1E18       Filtrar placas, separadas por vírgula
  --limite N            Limitar veículos após os filtros
  --arquivo CAMINHO     Lista JSON (padrão: scripts/dados/veiculos-multas.json)
  --saida PASTA         Diretório dos relatórios (padrão: resultados)
  --salvar-respostas    Gravar também cada resposta completa, incluindo a URL do PDF
  --simular            Mostrar o lote sem consultar a API ou gravar relatórios
  --help                Mostrar esta ajuda

Token: MULTAS_API_TOKEN ou TOKEN; carrega o .env do projeto sem sobrescrever o ambiente.
Porta: PORT do ambiente/.env, ou 3000. Inicie a API em outro terminal com npm start.
Saída: resumo.json, resumo.csv e resultados.ndjson (atualizado a cada resposta).
Códigos de saída: 0 = quantidades apuradas nas fontes; 1 = quantidade desconhecida, consulta inconclusiva ou erro; 2 = erro de execução/configuração.
Resultados parciais distinguem ocorrências, zero nas fontes e multas não apuradas.
Zero nas fontes não confirma ausência nacional. Referências históricas não comprovam dívida atual.
Timeout do cliente não cancela os coletores já iniciados no servidor. Sem retries.
`;

function inteiroPositivo(valor, nome, padrao, maximo = Number.MAX_SAFE_INTEGER) {
    if (valor === undefined) return padrao;
    const numero = Number(valor);
    if (!/^\d+$/.test(valor) || !Number.isSafeInteger(numero) || numero < 1 || numero > maximo) {
        throw new Error(`${nome} deve ser um inteiro entre 1 e ${maximo}.`);
    }
    return numero;
}

function lerOpcoes() {
    const { values } = parseArgs({ options: {
        concorrencia: { type: 'string' }, 'timeout-ms': { type: 'string' }, url: { type: 'string' },
        uf: { type: 'string' }, placa: { type: 'string' }, limite: { type: 'string' },
        arquivo: { type: 'string' }, saida: { type: 'string' },
        'salvar-respostas': { type: 'boolean' }, simular: { type: 'boolean' }, help: { type: 'boolean' }, nacional: { type: 'boolean' },
    } });
    if (values.help) return { ajuda: true };
    require('dotenv').config({ path: join(raiz, '.env') });
    const url = new URL(values.url ?? process.env.MULTAS_API_URL ?? `http://localhost:${process.env.PORT || 3000}`);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error('Informe a URL base HTTP(S), sem credenciais, query ou fragmento.');
    }
    url.pathname = url.pathname.replace(/\/$/, '') + (values.nacional ? '/multas/nacional' : '/multas');
    const filtrosUf = values.uf?.toUpperCase().split(',').map(uf => uf.trim());
    const filtrosPlaca = values.placa?.toUpperCase().split(',').map(placa => placa.trim());
    if (filtrosUf?.some(uf => !ufs.has(uf))) throw new Error('Filtro de UF inválido.');
    if (filtrosPlaca?.some(placa => !/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(placa))) throw new Error('Filtro de placa inválido.');
    return {
        endpoint: url.href,
        nacional: values.nacional === true,
        token: process.env.MULTAS_API_TOKEN || process.env.TOKEN,
        concorrencia: inteiroPositivo(values.concorrencia, '--concorrencia', 3),
        timeoutMs: inteiroPositivo(values['timeout-ms'], '--timeout-ms', timeoutPadraoMs, 2147483647),
        limite: inteiroPositivo(values.limite, '--limite', Number.MAX_SAFE_INTEGER),
        arquivo: resolve(values.arquivo ?? join(__dirname, 'dados/veiculos-multas.json')),
        saida: resolve(values.saida ?? join(raiz, 'resultados')),
        salvarRespostas: values['salvar-respostas'] === true,
        simular: values.simular === true, filtrosUf, filtrosPlaca,
    };
}

function lerVeiculos(opcoes) {
    const dados = JSON.parse(readFileSync(opcoes.arquivo, 'utf8').replace(/^\uFEFF/, ''));
    if (!Array.isArray(dados) || !dados.length) throw new Error('A lista de veículos deve ser um array JSON não vazio.');
    const placas = new Set();
    for (const [indice, veiculo] of dados.entries()) {
        if (!veiculo || !ufs.has(veiculo.uf) || typeof veiculo.placa !== 'string' || !/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(veiculo.placa)
            || typeof veiculo.renavam !== 'string' || !/^\d{11}$/.test(veiculo.renavam)
            || !(veiculo.multasReferencia === null || (Number.isSafeInteger(veiculo.multasReferencia) && veiculo.multasReferencia >= 0))
            || !(veiculo.observacao === null || typeof veiculo.observacao === 'string')
            || typeof veiculo.consultadaEm !== 'string' || !/^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])$/.test(veiculo.consultadaEm)) {
            throw new Error(`Veículo ${indice + 1} inválido: confira UF, placa, Renavam textual de 11 dígitos e referência histórica.`);
        }
        if (placas.has(veiculo.placa)) throw new Error(`Placa duplicada: ${veiculo.placa}.`);
        placas.add(veiculo.placa);
    }
    const selecionados = dados.filter(veiculo => (!opcoes.filtrosUf || opcoes.filtrosUf.includes(veiculo.uf))
        && (!opcoes.filtrosPlaca || opcoes.filtrosPlaca.includes(veiculo.placa))).slice(0, opcoes.limite);
    if (!selecionados.length) throw new Error('Nenhum veículo corresponde aos filtros.');
    return selecionados;
}

function contratoValido(corpo, veiculo, nacional) {
    const multas = corpo?.data?.debitosMultas;
    const consulta = corpo?.consulta;
    const identidade = corpo?.data?.dadosDoVeiculo;
    if (nacional && (consulta?.perfil !== 'nacional' || !identidade)) return false;
    if (identidade && (typeof identidade.placa !== 'string' || identidade.placa.trim().replace('-', '').toUpperCase() !== veiculo.placa ||
        typeof identidade.renavam !== 'string' || !/^\d{9,11}$/.test(identidade.renavam) || identidade.renavam.padStart(11, '0') !== veiculo.renavam)) return false;
    if (!multas || !consulta || !['parcial', 'inconclusiva'].includes(consulta.status)
        || typeof consulta.coberturaNacionalCompleta !== 'boolean'
        || !Array.isArray(consulta.fontesConsultadas) || !Array.isArray(consulta.fontesIndisponiveis)) return false;
    if (multas.quantidade === null) return multas.ocorrencia === null;
    return Number.isSafeInteger(multas.quantidade) && multas.quantidade >= 0
        && Array.isArray(multas.ocorrencia) && multas.quantidade === multas.ocorrencia.length;
}

function descreverFalhasFontes(codigos) {
    const motivos = {
        CAPTCHA_REQUIRED: 'CAPTCHA exigido', LOGIN_REQUIRED: 'login exigido',
        VERIFICACAO: 'verificação exigida pelo portal', TIMEOUT: 'prazo da consulta excedido',
        EXTRATO_INVALIDO: 'extrato fiscal inválido', EXTRATO_EXPIRADO: 'extrato fiscal expirado',
        INVALID_RESPONSE: 'resposta inválida', INVALID_INPUT: 'entrada rejeitada pela fonte',
        UNAVAILABLE: 'fonte indisponível', INDISPONIVEL: 'fonte indisponível',
        CHANGED: 'formato do portal alterado', LIMIT_REACHED: 'limite de consulta atingido', LIMIT: 'limite de consulta atingido',
    };
    return codigos.map(codigo => {
        const motivo = Object.entries(motivos).find(([sufixo]) => String(codigo).endsWith(sufixo))?.[1];
        return `${codigo}: ${motivo ?? 'falha informada pela fonte'}`;
    }).join('; ');
}

function classificarConsulta(corpo) {
    if (corpo.consulta.status === 'inconclusiva') return 'inconclusiva';
    const quantidade = corpo.data.debitosMultas.quantidade;
    if (quantidade === null) return 'parcial_sem_multas_apuradas';
    return quantidade > 0 ? 'parcial_com_ocorrencias' : 'parcial_sem_ocorrencias';
}

function quantidadeApurada(resultado) {
    return ['parcial_com_ocorrencias', 'parcial_sem_ocorrencias'].includes(resultado.resultado);
}

async function consultar(veiculo, opcoes) {
    const inicio = performance.now();
    const sinal = AbortSignal.timeout(opcoes.timeoutMs);
    let corpo;
    let texto = '';
    const resultado = {
        ...veiculo, consultadoEm: new Date().toISOString(), duracaoMs: 0,
        httpStatus: null, resultado: 'erro_rede', erro: null, quantidade: null,
        comparacao: 'desconhecida', diferenca: null, statusConsulta: null,
        coberturaNacionalCompleta: null, fontesConsultadas: [], fontesIndisponiveis: [],
    };
    try {
        // O fetch tem timeout interno de cinco minutos, menor que a sincronização do acervo.
        const resposta = await axios.post(opcoes.endpoint, { placa: veiculo.placa, renavam: veiculo.renavam }, {
            signal: sinal, timeout: 0, maxRedirects: 0, responseType: 'text',
            transformResponse: texto => texto, validateStatus: () => true,
            headers: { 'Content-Type': 'application/json', Accept: 'application/json', token: opcoes.token },
        });
        resultado.httpStatus = resposta.status;
        texto = resposta.data;
        try { corpo = JSON.parse(texto); } catch {
            // Proxies e erros de autenticação podem devolver HTML/texto; ainda registramos o HTTP.
        }
        const consulta = corpo?.consulta;
        resultado.statusConsulta = typeof consulta?.status === 'string' ? consulta.status : null;
        resultado.coberturaNacionalCompleta = typeof consulta?.coberturaNacionalCompleta === 'boolean' ? consulta.coberturaNacionalCompleta : null;
        resultado.fontesConsultadas = Array.isArray(consulta?.fontesConsultadas) ? consulta.fontesConsultadas : [];
        resultado.fontesIndisponiveis = Array.isArray(consulta?.fontesIndisponiveis) ? consulta.fontesIndisponiveis : [];
        const valido = contratoValido(corpo, veiculo, opcoes.nacional);
        const inconclusivaEsperada = resposta.status === 502 && valido && consulta.status === 'inconclusiva';
        if ((resposta.status < 200 || resposta.status >= 300) && !inconclusivaEsperada) {
            resultado.resultado = 'erro_http';
            resultado.erro = `HTTP ${resposta.status}`;
        } else if (!valido) {
            resultado.resultado = 'resposta_invalida';
            resultado.erro = 'JSON fora do contrato de consulta de multas.';
        } else {
            resultado.resultado = classificarConsulta(corpo);
            resultado.quantidade = corpo.data.debitosMultas.quantidade;
            if (resultado.resultado === 'inconclusiva') resultado.erro = 'Consulta inconclusiva.';
            if (resultado.quantidade === null) {
                resultado.erro = `${resultado.erro ?? 'Consulta parcial.'} Quantidade de multas desconhecida.`;
            }
        }
        if (resultado.erro && resultado.fontesIndisponiveis.length) {
            resultado.erro += ` Fontes: ${descreverFalhasFontes(resultado.fontesIndisponiveis)}.`;
        }
    } catch (erro) {
        resultado.resultado = sinal.aborted ? 'timeout' : 'erro_rede';
        resultado.erro = sinal.aborted ? `Prazo de ${opcoes.timeoutMs} ms excedido.` : `Falha de conexão: ${erro.cause?.code ?? erro.name}`;
    }
    if (resultado.quantidade !== null) {
        resultado.comparacao = veiculo.multasReferencia === null ? 'sem_referencia_numerica'
            : resultado.quantidade === veiculo.multasReferencia ? 'igual' : 'diferente';
        if (veiculo.multasReferencia !== null) resultado.diferenca = resultado.quantidade - veiculo.multasReferencia;
    }
    resultado.duracaoMs = Math.round(performance.now() - inicio);
    return { resultado, resposta: corpo === undefined ? { corpoTexto: texto } : corpo };
}

function descreverResultado(resultado) {
    const descricoes = {
        parcial_com_ocorrencias: 'parcial com ocorrências',
        parcial_sem_ocorrencias: 'parcial sem ocorrências nas fontes; não confirma ausência nacional',
        parcial_sem_multas_apuradas: 'parcial; multas desconhecidas',
        inconclusiva: 'consulta inconclusiva', erro_http: 'erro HTTP', resposta_invalida: 'resposta inválida',
        timeout: 'prazo excedido', erro_rede: 'falha de conexão',
    };
    const diagnostico = resultado.erro ?? (resultado.fontesIndisponiveis.length
        ? `Fontes: ${descreverFalhasFontes(resultado.fontesIndisponiveis)}` : null);
    return `${descricoes[resultado.resultado]}${diagnostico ? ` | ${diagnostico}` : ''}`;
}

function escreverCsv(diretorio, resultados) {
    const campos = ['uf', 'placa', 'renavam', 'multasReferencia', 'observacao', 'consultadaEm', 'quantidade',
        'comparacao', 'diferenca', 'httpStatus', 'resultado', 'statusConsulta', 'coberturaNacionalCompleta',
        'duracaoMs', 'consultadoEm', 'fontesConsultadas', 'fontesIndisponiveis', 'erro'];
    const celula = valor => {
        let texto = Array.isArray(valor) ? valor.join(' | ') : String(valor ?? '');
        if (/^[=+@\-\t\r]/.test(texto)) texto = "'" + texto;
        return '"' + texto.replace(/"/g, '""') + '"';
    };
    const linhas = [campos, ...resultados.map(resultado => campos.map(campo => resultado[campo]))];
    writeFileSync(join(diretorio, 'resumo.csv'), '\uFEFF' + linhas.map(linha => linha.map(celula).join(';')).join('\r\n') + '\r\n');
}

async function executarLote(veiculos, opcoes) {
    mkdirSync(opcoes.saida, { recursive: true });
    const diretorio = mkdtempSync(join(opcoes.saida, `consulta-${new Date().toISOString().replace(/[:.]/g, '-')}-`));
    const inicio = performance.now();
    const iniciadoEm = new Date().toISOString();
    const resultados = new Array(veiculos.length);
    let proximo = 0;
    let concluidos = 0;
    console.log(`${veiculos.length} veículos | concorrência ${Math.min(opcoes.concorrencia, veiculos.length)} | timeout ${opcoes.timeoutMs} ms`);
    console.log(`Endpoint: ${opcoes.endpoint}\nRelatórios: ${diretorio}`);
    console.log('Consulta com cobertura parcial. Referências históricas não comprovam dívida atual.');
    async function trabalhador() {
        while (proximo < veiculos.length) {
            const indice = proximo++;
            const { resultado, resposta } = await consultar(veiculos[indice], opcoes);
            resultados[indice] = resultado;
            // O diário preserva os resultados concluídos mesmo se o processo for interrompido.
            appendFileSync(join(diretorio, 'resultados.ndjson'), JSON.stringify(resultado) + '\n');
            if (opcoes.salvarRespostas) writeFileSync(join(diretorio, `${resultado.uf}-${resultado.placa}.json`), JSON.stringify(resposta, null, 2) + '\n');
            console.log(`[${++concluidos}/${veiculos.length}] ${resultado.uf} ${resultado.placa} | ${descreverResultado(resultado)} | HTTP ${resultado.httpStatus ?? '-'} | autos ${resultado.quantidade ?? 'desconhecidos'} / referência histórica ${resultado.multasReferencia ?? '?'} | ${resultado.duracaoMs} ms`);
        }
    }
    await Promise.all(Array.from({ length: Math.min(opcoes.concorrencia, veiculos.length) }, trabalhador));
    const duracaoMs = Math.round(performance.now() - inicio);
    const tempos = resultados.map(resultado => resultado.duracaoMs).sort((a, b) => a - b);
    const contar = condicao => resultados.filter(condicao).length;
    const resumo = {
        total: resultados.length,
        sucessos: contar(quantidadeApurada), falhas: contar(r => !quantidadeApurada(r)),
        porResultado: resultados.reduce((contagens, r) => {
            contagens[r.resultado] = (contagens[r.resultado] ?? 0) + 1;
            return contagens;
        }, {}),
        quantidadesIguais: contar(r => r.comparacao === 'igual'), quantidadesDiferentes: contar(r => r.comparacao === 'diferente'),
        quantidadesDesconhecidas: contar(r => r.quantidade === null), semReferenciaNumerica: contar(r => r.multasReferencia === null),
        duracaoMs, mediaMs: Math.round(tempos.reduce((soma, tempo) => soma + tempo, 0) / tempos.length),
        p50Ms: tempos[Math.ceil(tempos.length * 0.5) - 1], p95Ms: tempos[Math.ceil(tempos.length * 0.95) - 1],
    };
    writeFileSync(join(diretorio, 'resumo.json'), JSON.stringify({
        iniciadoEm, finalizadoEm: new Date().toISOString(), endpoint: opcoes.endpoint,
        concorrencia: Math.min(opcoes.concorrencia, veiculos.length), timeoutMs: opcoes.timeoutMs,
        nota: 'Sucessos indicam quantidade apurada nas fontes, inclusive zero, sem cobertura nacional completa. Quantidades históricas não comprovam dívida atual. HTTP 200 não comprova multas apuradas; null significa desconhecido.',
        resumo, resultados,
    }, null, 2) + '\n');
    escreverCsv(diretorio, resultados);
    console.log(`Concluído: ${resumo.sucessos} quantidades apuradas nas fontes, ${resumo.falhas} consultas não apuradas ou com erro, ${resumo.quantidadesDiferentes} diferenças históricas, ${resumo.quantidadesDesconhecidas} quantidades desconhecidas.`);
    console.log(`Resultados: ${Object.entries(resumo.porResultado).map(([status, total]) => `${status}=${total}`).join(' | ')}`);
    console.log(`Tempo: ${duracaoMs} ms | p50: ${resumo.p50Ms} ms | p95: ${resumo.p95Ms} ms`);
    return resumo.falhas ? 1 : 0;
}

async function main() {
    const opcoes = lerOpcoes();
    if (opcoes.ajuda) { console.log(ajuda); return; }
    const veiculos = lerVeiculos(opcoes);
    if (opcoes.simular) {
        console.log(`Simulação: ${veiculos.length} veículos, concorrência ${Math.min(opcoes.concorrencia, veiculos.length)}, endpoint ${opcoes.endpoint}`);
        console.table(veiculos);
        return;
    }
    if (!opcoes.token?.trim()) throw new Error('Configure MULTAS_API_TOKEN ou TOKEN no ambiente/.env.');
    process.exitCode = await executarLote(veiculos, opcoes);
}

main().catch(erro => {
    console.error(`Erro: ${erro.message}`);
    process.exitCode = 2;
});
