"""Lê a cauda pública do acervo de Uberlândia sem consultar identificadores de veículos."""

import json
import re
import threading
import time
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from urllib.parse import urlencode

CATALOGO_URL = "https://api.queridodiario.org.br/gazettes"
ESPELHO_URL = "https://data.queridodiario.ok.org.br/3170206/"
TAMANHO_PAGINA = 100
LIMITE_EDICOES = 2000
LIMITE_CATALOGO_BYTES = 4 * 1024 * 1024
LIMITE_TEXTO_BYTES = 16 * 1024 * 1024
LIMITE_TOTAL_BYTES = 256 * 1024 * 1024
TIMEOUT_REDE = 45
PRAZO_DOWNLOAD = 120
CONCORRENCIA = 3
INTERVALO_REQUISICOES = 1.05
USER_AGENT = "api-multas/0.0.1 (leitor do acervo publico de Uberlandia)"
_intervalo_lock = threading.Lock()
_ultima_requisicao = 0.0


class ErroComplemento(RuntimeError):
    def __init__(self, codigo, mensagem):
        super().__init__(mensagem)
        self.codigo = codigo


def _formato_invalido():
    return ErroComplemento("UBERLANDIA_ACERVO_CHANGED", "O complemento não apresentou uma edição ou paginação reconhecida.")


def _excedeu_limite():
    return ErroComplemento("UBERLANDIA_ACERVO_LIMIT", "O complemento excedeu um limite de leitura ou de tempo.")


def _indisponivel():
    return ErroComplemento("UBERLANDIA_ACERVO_UNAVAILABLE", "Não foi possível concluir a leitura do complemento público.")


class _SemRedirecionamento(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        raise _formato_invalido()


def _respeitar_intervalo():
    global _ultima_requisicao
    # O serviço público documenta sessenta requisições por minuto.
    with _intervalo_lock:
        restante = INTERVALO_REQUISICOES - (time.monotonic() - _ultima_requisicao)
        if restante > 0:
            time.sleep(restante)
        _ultima_requisicao = time.monotonic()


def _baixar_recurso(url, limite):
    _respeitar_intervalo()
    pedido = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "identity"})
    cliente = urllib.request.build_opener(_SemRedirecionamento())
    prazo = time.monotonic() + PRAZO_DOWNLOAD
    with cliente.open(pedido, timeout=TIMEOUT_REDE) as resposta:
        if resposta.status != 200 or resposta.geturl() != url:
            raise _formato_invalido()
        tamanho = resposta.headers.get("Content-Length")
        if tamanho and not tamanho.isdigit():
            raise _formato_invalido()
        if tamanho and int(tamanho) > limite:
            raise _excedeu_limite()
        dados = bytearray()
        while True:
            if time.monotonic() >= prazo:
                raise _excedeu_limite()
            bloco = resposta.read(min(65536, limite - len(dados) + 1))
            if not bloco:
                break
            dados.extend(bloco)
            if len(dados) > limite:
                raise _excedeu_limite()
        if tamanho and len(dados) != int(tamanho):
            raise _formato_invalido()
        return bytes(dados)


def _ler_bytes(url, limite):
    try:
        dados = _baixar_recurso(url, limite)
        if not isinstance(dados, bytes):
            raise _formato_invalido()
        if len(dados) > limite:
            raise _excedeu_limite()
        return dados
    except ErroComplemento:
        raise
    except Exception:
        raise _indisponivel() from None


def _validar_edicao(item, inicial, final):
    if not isinstance(item, dict) or str(item.get("territory_id")) != "3170206" or item.get("state_code") != "MG":
        raise _formato_invalido()
    publicacao = item.get("date")
    if not isinstance(publicacao, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", publicacao):
        raise _formato_invalido()
    try:
        publicada_em = date.fromisoformat(publicacao)
    except ValueError:
        raise _formato_invalido() from None
    if not inicial <= publicada_em <= final:
        raise _formato_invalido()
    texto_url, pdf_url = item.get("txt_url"), item.get("url")
    padrao = re.escape(ESPELHO_URL + publicacao + "/") + r"[0-9a-f]{40}\.txt"
    if not isinstance(texto_url, str) or not re.fullmatch(padrao, texto_url):
        raise _formato_invalido()
    if pdf_url != texto_url[:-4] + ".pdf":
        raise _formato_invalido()
    return publicacao, pdf_url, texto_url


def _listar_edicoes(inicial, final):
    edicoes, vistas = [], set()
    total = None
    while total is None or len(edicoes) < total:
        consulta = urlencode({"territory_ids": "3170206", "published_since": inicial.isoformat(),
                              "published_until": final.isoformat(), "size": TAMANHO_PAGINA,
                              "offset": len(edicoes), "sort_by": "ascending_date"})
        dados = _ler_bytes(CATALOGO_URL + "?" + consulta, LIMITE_CATALOGO_BYTES)
        try:
            pagina = json.loads(dados.decode("utf-8"))
        except (UnicodeError, ValueError):
            raise _formato_invalido() from None
        if not isinstance(pagina, dict) or type(pagina.get("total_gazettes")) is not int:
            raise _formato_invalido()
        quantidade, itens = pagina["total_gazettes"], pagina.get("gazettes")
        if quantidade > LIMITE_EDICOES:
            raise _excedeu_limite()
        if quantidade < 0 or (total is not None and total != quantidade) or not isinstance(itens, list):
            raise _formato_invalido()
        total = quantidade
        if len(itens) != min(TAMANHO_PAGINA, total - len(edicoes)):
            raise _formato_invalido()
        for item in itens:
            edicao = _validar_edicao(item, inicial, final)
            if edicao[2] in vistas or (edicoes and edicao[0] < edicoes[-1][0]):
                raise _formato_invalido()
            vistas.add(edicao[2])
            edicoes.append(edicao)
    return edicoes


def _ler_edicao(edicao):
    publicacao, pdf_url, texto_url = edicao
    dados = _ler_bytes(texto_url, LIMITE_TEXTO_BYTES)
    try:
        texto = dados.decode("utf-8-sig")
    except UnicodeError:
        raise _formato_invalido() from None
    inicio = " ".join(unicodedata.normalize("NFKD", texto[:4000]).encode("ascii", "ignore").decode().lower().split())
    if len(texto.strip()) < 120 or "\x00" in texto or re.search(r"<!doctype\s+html|<html\b", inicio):
        raise _formato_invalido()
    if "diario oficial" not in inicio or "uberlandia" not in inicio:
        raise _formato_invalido()
    return publicacao, pdf_url, texto, len(dados)


def _ler_edicoes(edicoes):
    total_bytes = 0
    with ThreadPoolExecutor(max_workers=CONCORRENCIA) as executor:
        for inicio in range(0, len(edicoes), CONCORRENCIA):
            tarefas = [executor.submit(_ler_edicao, edicao) for edicao in edicoes[inicio:inicio + CONCORRENCIA]]
            for tarefa in tarefas:
                publicacao, pdf_url, texto, tamanho = tarefa.result()
                total_bytes += tamanho
                if total_bytes > LIMITE_TOTAL_BYTES:
                    raise _excedeu_limite()
                yield publicacao, pdf_url, texto


def preparar_edicoes_complementares(data_inicial, data_final):
    """Retorna a lista completa validada e uma fábrica de geradores que não repete o catálogo."""
    if type(data_inicial) is not date or type(data_final) is not date or data_inicial > data_final:
        raise _formato_invalido()
    edicoes = tuple(_listar_edicoes(data_inicial, data_final))
    return list(edicoes), lambda: _ler_edicoes(edicoes)


def edicoes_complementares(data_inicial, data_final):
    """Produz (data ISO, PDF do espelho, texto); o consumidor só confirma o lote ao esgotar o gerador."""
    _, ler = preparar_edicoes_complementares(data_inicial, data_final)
    yield from ler()
