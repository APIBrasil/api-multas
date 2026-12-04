import { Request, Response } from 'express';
import { derMg, descreverErroDerMG, obterPlacaAnteriorConfirmada } from './DERMGController';
import { diarioMg, descreverErroDiarioMG, prepararConsultaDiarioMG } from './DiarioMGController';
import type { mg } from './MGController';
import { editaisDerMG, descreverErroEditaisDerMG } from '../utils/editaisDerMG';
import { diarioUberlandia, descreverErroDiarioUberlandia, fonteSettranUberlandia } from '../utils/diarioUberlandia';
import { situacaoMultaUberlandia } from '../utils/situacaoMultaUberlandia';
import { acervoUberlandia, descreverErroAcervoUberlandia } from '../utils/acervoUberlandia';
import { diarioMunicipalAMM, descreverErroDiarioMunicipalAMM } from '../utils/diarioMunicipalAMM';
import {
    montarDadosDebitosMG, OcorrenciaMulta, ocorrenciasDerMG, ocorrenciasDetranMG, ocorrenciasDiarioMG,
} from '../utils/respostaDebitosMG';

type DescreverErro = (erro: unknown) => { status: number; code: string; message: string; service_url?: string };

async function consultarFonte<T>(buscar: () => Promise<T>, descrever: DescreverErro) {
    try {
        return await buscar();
    } catch (erro) {
        const { code, status } = descrever(erro);
        console.warn('Consulta de multas MG:', code, status);
        return undefined;
    }
}

function consultarDiarios(placa: string, dataInicial: string, dataFinal: string) {
    return Promise.all([
        consultarFonte(() => diarioMg.scrap(placa, dataInicial, dataFinal), descreverErroDiarioMG),
        consultarFonte(() => diarioUberlandia.consultar(placa), descreverErroDiarioUberlandia),
        consultarFonte(() => diarioMunicipalAMM.consultar(placa, dataInicial, dataFinal), descreverErroDiarioMunicipalAMM),
        consultarFonte(() => acervoUberlandia.consultar(placa, dataInicial, dataFinal), descreverErroAcervoUberlandia),
    ]);
}

function unirOcorrencias(ocorrencias: OcorrenciaMulta[]) {
    const unicas: OcorrenciaMulta[] = [];
    const porAuto = new Map<string, OcorrenciaMulta>();
    for (const ocorrencia of ocorrencias) {
        const { fonte, identificador } = ocorrencia;
        // O número do auto é atribuído pelo órgão. Autos sem órgão identificado podem coincidir.
        if (!fonte || !identificador) {
            unicas.push(ocorrencia);
            continue;
        }
        const nome = fonte.trim().toUpperCase();
        const orgao = /^(?:113200|DER[ /-]+MG)$/.test(nome) ? '113200'
            : /^(?:113100|DETRAN[ /-]+MG)$/.test(nome) ? '113100' : nome;
        const chave = JSON.stringify([orgao, identificador.trim().toUpperCase()]);
        const existente = porAuto.get(chave);
        if (!existente) {
            porAuto.set(chave, ocorrencia);
            unicas.push(ocorrencia);
        } else {
            if (existente.dataHoraMulta?.length === 10 && ocorrencia.dataHoraMulta?.startsWith(existente.dataHoraMulta + ' ')) {
                existente.dataHoraMulta = ocorrencia.dataHoraMulta;
            }
            for (const campo of Object.keys(ocorrencia) as (keyof OcorrenciaMulta)[]) {
                if (existente[campo] === null && ocorrencia[campo] !== null) {
                    Object.assign(existente, { [campo]: ocorrencia[campo] });
                }
            }
        }
    }
    return unicas;
}

async function conferirAutosMunicipais(autos: OcorrenciaMulta[], placa: string, renavam: string | undefined, incluirPagas: boolean) {
    if (!renavam) return autos;
    const resultado: (OcorrenciaMulta | null)[] = [...autos];
    const municipais = autos.map((auto, posicao) => ({ auto, posicao }))
        .filter(({ auto }) => auto.fonte === fonteSettranUberlandia && auto.identificador);
    for (let i = 0; i < municipais.length; i += 2) {
        await Promise.all(municipais.slice(i, i + 2).map(async ({ auto, posicao }) => {
            try {
                const detalhe = await situacaoMultaUberlandia.consultar(placa, renavam, auto.identificador!);
                if (detalhe.situacao === 'paga' && !incluirPagas) {
                    resultado[posicao] = null;
                } else {
                    resultado[posicao] = unirOcorrencias([detalhe.ocorrencia, auto])[0];
                }
            } catch {
                // O edital ainda comprova o AIT se o município não disponibilizar sua situação.
                console.warn('Consulta de multas MG: UBERLANDIA_SITUACAO_UNAVAILABLE');
            }
        }));
    }
    return resultado.filter((auto): auto is OcorrenciaMulta => auto !== null);
}

export async function consultarMultasMG(req: Request, res: Response, consultarDetran: typeof mg.scrap, descreverDetran: DescreverErro) {
    const consulta = prepararConsultaDiarioMG(req.body);
    if (!consulta) return res.status(400).json({ code: 'MG_INVALID_INPUT', message: 'Confira a placa, o ano de fabricação e as datas do período.' });
    const { renavam: documento } = req.body;
    if (req.body.incluirPagas !== undefined && typeof req.body.incluirPagas !== 'boolean') {
        return res.status(400).json({ code: 'MG_INVALID_INPUT', message: 'Informe incluirPagas como verdadeiro ou falso.' });
    }
    if (documento !== undefined && (typeof documento !== 'string' || !/^\d{9,11}$/.test(documento))) {
        return res.status(400).json({ code: 'MG_INVALID_INPUT', message: 'Informe o Renavam como texto com 9 a 11 dígitos.' });
    }
    const renavam: string | undefined = documento?.padStart(11, '0');

    const { placa, dataInicial, dataFinal } = consulta;
    const [der, detran, diarios] = await Promise.all([
        renavam ? consultarFonte(() => derMg.scrap(placa, renavam), descreverErroDerMG) : undefined,
        renavam ? consultarFonte(() => consultarDetran(placa, renavam), descreverDetran) : undefined,
        consultarDiarios(placa, dataInicial, dataFinal),
    ]);
    const [diario, uberlandia, amm, acervo] = diarios;
    const placaAnterior = obterPlacaAnteriorConfirmada(der, placa, renavam);
    const [diarioAnterior, uberlandiaAnterior, ammAnterior, acervoAnterior] = placaAnterior
        ? await consultarDiarios(placaAnterior, dataInicial, dataFinal) : [];
    const editais = der?.autos.length ? undefined : await consultarFonte(() => editaisDerMG.consultar(placa), descreverErroEditaisDerMG);
    const publicacoes = [...(diario?.publicacoes ?? []), ...(diarioAnterior?.publicacoes ?? [])];
    const autos = unirOcorrencias([
        ...ocorrenciasDerMG(der?.autos ?? []),
        ...ocorrenciasDetranMG(detran?.multas ?? []),
        ...ocorrenciasDiarioMG(publicacoes),
        ...(uberlandia ?? []),
        ...(uberlandiaAnterior ?? []),
        ...(acervo ?? []),
        ...(acervoAnterior ?? []),
        ...(amm ?? []),
        ...(ammAnterior ?? []),
        ...(editais?.ocorrencias ?? []),
    ]);
    const ocorrencias = await conferirAutosMunicipais(autos, placa, renavam, req.body.incluirPagas === true);
    const lista = ocorrencias.length || detran ? ocorrencias : null;
    const data = montarDadosDebitosMG(placa, renavam ?? null, lista, publicacoes);
    const temResposta = der || detran || diario || uberlandia || amm || acervo || editais;
    return res.status(temResposta ? 200 : 502).json({ homolog: false, data });
}
