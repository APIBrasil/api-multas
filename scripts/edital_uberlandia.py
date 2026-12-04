"""Leitura das tabelas de infrações nos editais públicos da SETTRAN de Uberlândia."""

import re
from datetime import date
from unicodedata import combining, normalize


def _normalizar(texto):
    return " ".join("".join(c for c in normalize("NFD", texto) if not combining(c)).lower().split())


_TITULO = re.compile(r"edital de notificacao de (autuacao|penalidade) por infracao de transito\b")
_ORGAO = re.compile(
    r"secretaria municipal (?:de )?transito e transportes (?:do municipio )?de uberlandia\b"
    r"|secretario municipal de transito e transportes da prefeitura municipal de uberlandia\b"
)
_PLACA = r"[A-Z]{3}-?[0-9][A-Z0-9][0-9]{2}"
_IDENTIFICACAO = rf"(?P<placa>{_PLACA})\s+(?P<ait>[A-Z]{{1,4}}-?\d{{5,12}})\s+(?P<data>\d{{2}}/\d{{2}}/\d{{4}})"
_DINHEIRO = r"(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}"
_LINHA = re.compile(_IDENTIFICACAO + rf"\s+(?P<codigo>\d{{3}}-\d{{2}})(?:\s+(?P<valor>{_DINHEIRO}))?", re.I)
_ANTIGA = re.compile(_IDENTIFICACAO + r"\s+(?P<hora>(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\s+(?P<resto>.+))?", re.I)
_FIM_ANTIGA = re.compile(rf"(?P<codigo>\d{{4}}\s*/\s*\d)(?:\s+(?P<valor>{_DINHEIRO}))?$")
_INICIO_PLACA = re.compile(r"^[A-Z]{3}-?[0-9][A-Z0-9]{2,}\b", re.I)
_ITEM_LEGENDA = re.compile(r"^(\d{3}-\d{2}|\d{4}\s*/\s*\d)(?:\s+(.+))?$")
_NOVO_ATO = re.compile(r"^(?:portaria|edital|decreto|extrato|contrato|resolucao|intimacao|anexo|aviso de licitacao)\b")
_SECAO = re.compile(r"^(?:uberlandia,|(?:secretari[oa] municipal|cnpj|cpf|processo|proprietario)\b)")


def _paginacao(linha):
    texto = _normalizar(linha)
    return (
        texto.replace(" ", "") == "uberlandia"
        or texto.startswith("diario oficial")
        or ("diario oficial" in texto and re.match(r"(?:[a-z]+-feira|sabado|domingo),", texto))
    )


def _cabecalho(linhas, inicio):
    # O texto extraído do PDF antigo divide até a palavra "Desdo-bramento" em duas linhas.
    for fim in range(inicio + 1, min(len(linhas), inicio + 10) + 1):
        texto = _normalizar(" ".join(linhas[inicio:fim]))
        texto = re.sub(r"-\s*", "", texto).replace(".", "").replace(" /", "/").replace("/ ", "/")
        moderno = re.fullmatch(r"placa nro ait data cod infr/desdobr( valor)?", texto)
        antigo = re.fullmatch(r"placa nro ait data hora local da infracao cod infra?/des(?:dob|dobr|dobramento)( valor)?", texto)
        if moderno or antigo:
            com_valor = texto.endswith(" valor")
            if not com_valor and fim < len(linhas) and _normalizar(linhas[fim]) == "valor":
                com_valor, fim = True, fim + 1
            return fim, bool(antigo), com_valor
    return None


def _inicio_legenda(linhas, inicio):
    if _normalizar(linhas[inicio]) == "codigos de infracao constantes desta publicacao":
        inicio += 1
    for fim in range(inicio + 1, min(len(linhas), inicio + 6) + 1):
        texto = _normalizar(" ".join(linhas[inicio:fim]))
        texto = re.sub(r"[-.]\s*", "", texto).replace(" ", "")
        if re.fullmatch(r"(?:cod(?:igo)?d[ae])?infr(?:a|acao)?/des(?:dob|dobr|dobramento)descricaodainfracao", texto):
            return fim
    return None


def _legenda(linhas, inicio):
    descricoes = {}
    codigo, partes = None, []
    for linha in linhas[inicio:]:
        if _paginacao(linha):
            continue
        texto = _normalizar(linha)
        if _NOVO_ATO.match(texto) or _SECAO.match(texto) or _INICIO_PLACA.match(linha):
            break
        item = _ITEM_LEGENDA.fullmatch(linha)
        if item:
            if codigo and partes:
                descricoes[codigo] = " ".join(partes)
            codigo, descricao = item.groups()
            codigo = codigo.replace(" ", "")
            partes = [descricao] if descricao else []
            if partes:
                descricoes[codigo] = descricao
        elif codigo and len(partes) < 5:
            partes.append(linha)
        else:
            break
    # A última linha isolada pode ser o início da publicação seguinte.
    # Só associamos continuações à descrição quando o próximo código delimita o texto.
    return descricoes


def _registro(identificacao, campos, local=None):
    dia, mes, ano = map(int, identificacao["data"].split("/"))
    try:
        data = date(ano, mes, dia).isoformat()
    except ValueError:
        return None
    hora = identificacao.groupdict().get("hora")
    if hora:
        data += " " + hora[:5]
    valor = campos["valor"]
    centavos = int(valor.replace(".", "").replace(",", "")) if valor else None
    return (identificacao["placa"].upper().replace("-", ""), identificacao["ait"].upper(), data,
            re.sub(r"\s+", "", campos["codigo"]), centavos, local)


def _tabela(linhas, inicio, antiga, com_valor):
    registros = []
    identificacao, endereco = None, []
    descricoes = {}
    i = inicio
    while i < len(linhas):
        linha = linhas[i]
        i += 1
        if _paginacao(linha):
            continue
        if linha.lower().startswith("placa "):
            cabecalho = _cabecalho(linhas, i - 1)
            if not cabecalho or cabecalho[1:] != (antiga, com_valor):
                break
            i = cabecalho[0]
            identificacao, endereco = None, []
            continue
        if linha.lower().startswith(("infr", "cód", "cod")):
            legenda = _inicio_legenda(linhas, i - 1)
            if legenda is not None:
                descricoes = _legenda(linhas, legenda)
                break
        texto = _normalizar(linha)
        if _NOVO_ATO.match(texto) or _SECAO.match(texto):
            break
        registro = None
        if not antiga:
            item = _LINHA.fullmatch(linha)
            if item and bool(item["valor"]) == com_valor:
                registro = _registro(item, item)
            elif not _INICIO_PLACA.match(linha):
                break
        else:
            if _INICIO_PLACA.match(linha):
                identificacao, endereco = _ANTIGA.fullmatch(linha), []
                if not identificacao or not identificacao["resto"]:
                    continue
                linha = identificacao["resto"]
            if identificacao is None:
                break
            fim = _FIM_ANTIGA.search(linha)
            if fim and (fim.start() == 0 or linha[fim.start() - 1].isspace()):
                prefixo = linha[:fim.start()].strip()
                if prefixo:
                    endereco.append(prefixo)
                if bool(fim["valor"]) == com_valor:
                    registro = _registro(identificacao, fim, " ".join(endereco) or None)
                identificacao, endereco = None, []
            elif len(endereco) < 10 and len(linha) <= 160:
                endereco.append(linha)
            else:
                identificacao, endereco = None, []
        if registro is not None:
            registros.append(registro)
    for placa, ait, data, codigo, valor, local in registros:
        yield placa, ait, data, codigo, descricoes.get(codigo), valor, local


def ocorrencias_edital(texto):
    """Gera (placa, AIT, data ISO, código, descrição, valor em centavos, local) por linha publicada."""
    for trecho in re.split(r"(?im)(?=^[ \t]*edital\b)", texto):
        if not trecho.lstrip().lower().startswith("edital"):
            continue
        linhas = [linha.strip() for linha in trecho.splitlines() if linha.strip()]
        titulo = _TITULO.match(_normalizar(" ".join(linhas[:3])))
        if not titulo:
            continue
        for i, linha in enumerate(linhas[:100]):
            if i and _NOVO_ATO.match(_normalizar(linha)):
                break
            if not linha.lower().startswith("placa "):
                continue
            cabecalho = _cabecalho(linhas, i)
            if cabecalho and _ORGAO.search(_normalizar(" ".join(linhas[:i]))):
                inicio, antiga, com_valor = cabecalho
                if com_valor == (titulo[1] == "penalidade"):
                    yield from _tabela(linhas, inicio, antiga, com_valor)
            break
