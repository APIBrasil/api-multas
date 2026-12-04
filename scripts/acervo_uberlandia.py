"""Indexa edições públicas de Uberlândia, preservando cada ano até sua substituição completa."""

import contextlib
import hashlib
import json
import re
import sqlite3
import sys
import tempfile
import time
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

CATALOGO_URL = "https://api.queridodiario.org.br/aggregates/MG?territory_id=3170206"
AGREGADOS_URL = "https://data.queridodiario.ok.org.br/aggregates/MG/"
USER_AGENT = "api-multas/0.0.1 (leitor do acervo publico de Uberlandia)"
LIMITE_CATALOGO_BYTES = 2 * 1024 * 1024
LIMITE_ZIP_BYTES = 128 * 1024 * 1024
LIMITE_XML_BYTES = 512 * 1024 * 1024
LIMITE_EDICOES = 2000
LIMITE_OCORRENCIAS = 2000000
TIMEOUT_REDE = 20
PRAZO_DOWNLOAD = 180
TENTATIVAS_WAL = 6
INTERVALO_WAL = 0.05
FIM_PORTAL_ANTIGO = date(2026, 9, 30)
PADRAO_PLACA = re.compile(r"[A-Z]{3}[0-9][A-Z0-9][0-9]{2}\Z")


class ErroAcervo(RuntimeError):
    def __init__(self, codigo, mensagem):
        super().__init__(mensagem)
        self.codigo = codigo


def formato_invalido():
    return ErroAcervo("UBERLANDIA_ACERVO_CHANGED", "O acervo não apresentou um catálogo ou uma edição reconhecida.")


def excedeu_limite():
    return ErroAcervo("UBERLANDIA_ACERVO_LIMIT", "O acervo excedeu um limite de leitura ou de tempo.")


def sem_indice():
    return ErroAcervo("UBERLANDIA_ACERVO_UNAVAILABLE", "Não há ano indexado disponível para o período informado.")


def data_iso(valor):
    if not isinstance(valor, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", valor):
        raise formato_invalido()
    try:
        return date.fromisoformat(valor)
    except ValueError:
        raise formato_invalido() from None


def validar_periodo(inicio, fim):
    inicial, final = data_iso(inicio), data_iso(fim)
    if inicial > final:
        raise formato_invalido()
    return inicial, final


def url_agregado(ano):
    return f"{AGREGADOS_URL}mguberlandia_3170206_{ano}.zip"


# Rede: o catálogo informa a versão, mas nunca escolhe a URL de download.
class SemRedirecionamento(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        raise formato_invalido()


def baixar_recurso(url, limite):
    arquivo = tempfile.TemporaryFile()
    prazo = time.monotonic() + PRAZO_DOWNLOAD
    pedido = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "identity"})
    try:
        cliente = urllib.request.build_opener(SemRedirecionamento())
        with cliente.open(pedido, timeout=TIMEOUT_REDE) as resposta:
            if resposta.status != 200 or resposta.geturl() != url:
                raise formato_invalido()
            tamanho = resposta.headers.get("Content-Length")
            if tamanho and (not tamanho.isdigit() or int(tamanho) > limite):
                raise excedeu_limite()
            total = 0
            while True:
                if time.monotonic() >= prazo:
                    raise excedeu_limite()
                bloco = resposta.read(min(65536, limite - total + 1))
                if not bloco:
                    break
                total += len(bloco)
                if total > limite:
                    raise excedeu_limite()
                arquivo.write(bloco)
        arquivo.seek(0)
        return arquivo
    except Exception:
        arquivo.close()
        raise


def validar_catalogo(dados):
    if not isinstance(dados, dict) or dados.get("state_code") != "MG" or str(dados.get("territory_id")) != "3170206":
        raise formato_invalido()
    itens = dados.get("aggregates")
    if not isinstance(itens, list) or len(itens) > 300:
        raise formato_invalido()
    anos = {}
    for item in itens:
        if not isinstance(item, dict) or item.get("state_code") != "MG" or str(item.get("territory_id")) != "3170206":
            raise formato_invalido()
        ano = str(item.get("year", ""))
        versao = item.get("hash_info")
        if not re.fullmatch(r"[12]\d{3}", ano) or not isinstance(versao, str) or not 1 <= len(versao) <= 256:
            raise formato_invalido()
        caminho = url_agregado(ano).removeprefix("https://")
        if item.get("file_path") not in (caminho, caminho.replace(".org.br/", ".org.br", 1), "https://" + caminho):
            raise formato_invalido()
        if int(ano) in anos:
            raise formato_invalido()
        anos[int(ano)] = versao
    return anos


# Persistência: leitores continuam vendo o ano anterior durante sua reconstrução.
def habilitar_wal(conexao):
    for tentativa in range(TENTATIVAS_WAL):
        try:
            conexao.execute("PRAGMA journal_mode=WAL")
            return
        except sqlite3.OperationalError as erro:
            codigo = getattr(erro, "sqlite_errorcode", None)
            # Python 3.10 não expõe o código; o fallback fica restrito à mensagem nativa de SQLITE_BUSY (5).
            ocupado = (codigo & 0xFF) == 5 if codigo is not None else str(erro) == "database is locked"
            if not ocupado or tentativa == TENTATIVAS_WAL - 1:
                raise
            # A troca inicial de journal pode ignorar busy_timeout quando outra conexão abre o mesmo banco.
            time.sleep(INTERVALO_WAL * (tentativa + 1))


def abrir_indice(arquivo):
    caminho = Path(arquivo)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    conexao = sqlite3.connect(caminho, timeout=30)
    try:
        if conexao.execute("PRAGMA user_version").fetchone()[0] not in (0, 1):
            raise formato_invalido()
        habilitar_wal(conexao)
        conexao.execute("PRAGMA foreign_keys=ON")
        conexao.executescript("""
            CREATE TABLE IF NOT EXISTS controle (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS catalogo (ano INTEGER PRIMARY KEY, versao TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS anos (
                ano INTEGER PRIMARY KEY, versao TEXT NOT NULL, edicoes INTEGER NOT NULL,
                atualizado_em TEXT NOT NULL, ultima_publicacao TEXT
            );
            CREATE TABLE IF NOT EXISTS ocorrencias (
                ano INTEGER NOT NULL REFERENCES anos(ano), data_publicacao TEXT NOT NULL,
                origem TEXT NOT NULL, placa TEXT NOT NULL, ait TEXT NOT NULL,
                data_infracao TEXT NOT NULL, codigo TEXT NOT NULL, descricao TEXT,
                valor_centavos INTEGER, local TEXT
            );
            CREATE INDEX IF NOT EXISTS ocorrencias_placa_data ON ocorrencias(placa, data_publicacao);
            CREATE INDEX IF NOT EXISTS ocorrencias_ano ON ocorrencias(ano);
            CREATE TABLE IF NOT EXISTS coberturas (
                inicio TEXT NOT NULL, fim TEXT NOT NULL, verificado_em TEXT NOT NULL,
                fingerprint TEXT,
                PRIMARY KEY (inicio, fim)
            );
            CREATE TABLE IF NOT EXISTS ocorrencias_complementares (
                data_publicacao TEXT NOT NULL, origem TEXT NOT NULL, placa TEXT NOT NULL,
                ait TEXT NOT NULL, data_infracao TEXT NOT NULL, codigo TEXT NOT NULL,
                descricao TEXT, valor_centavos INTEGER, local TEXT
            );
            CREATE INDEX IF NOT EXISTS complementares_placa_data
                ON ocorrencias_complementares(placa, data_publicacao);
            PRAGMA user_version=1;
        """)
        with conexao:
            conexao.execute("BEGIN IMMEDIATE")
            if "ultima_publicacao" not in {campo[1] for campo in conexao.execute("PRAGMA table_info(anos)")}:
                conexao.execute("ALTER TABLE anos ADD COLUMN ultima_publicacao TEXT")
            if "fingerprint" not in {campo[1] for campo in conexao.execute("PRAGMA table_info(coberturas)")}:
                conexao.execute("ALTER TABLE coberturas ADD COLUMN fingerprint TEXT")
        return conexao
    except Exception:
        conexao.close()
        raise


def atualizar_catalogo(conexao, baixar, hoje):
    verificado = conexao.execute("SELECT valor FROM controle WHERE chave='catalogo_data'").fetchone()
    if verificado and verificado[0] == hoje.isoformat():
        return dict(conexao.execute("SELECT ano, versao FROM catalogo"))
    with baixar(CATALOGO_URL, LIMITE_CATALOGO_BYTES) as resposta:
        conteudo = resposta.read(LIMITE_CATALOGO_BYTES + 1)
        if len(conteudo) > LIMITE_CATALOGO_BYTES:
            raise excedeu_limite()
        anos = validar_catalogo(json.loads(conteudo.decode("utf-8")))
    with conexao:
        conexao.execute("DELETE FROM catalogo")
        conexao.executemany("INSERT INTO catalogo VALUES (?, ?)", anos.items())
        conexao.execute("INSERT OR REPLACE INTO controle VALUES ('catalogo_data', ?)", (hoje.isoformat(),))
    return anos


def texto_unico(elemento, caminho):
    campos = elemento.findall(caminho)
    if len(campos) != 1 or len(campos[0]) or not campos[0].text or not campos[0].text.strip():
        raise formato_invalido()
    return campos[0].text.strip()


def validar_meta(meta, ano):
    municipio = unicodedata.normalize("NFKD", texto_unico(meta, "municipio"))
    municipio = "".join(c for c in municipio if not unicodedata.combining(c)).lower()
    if (texto_unico(meta, "uf") != "MG" or texto_unico(meta, "ano_publicacao") != str(ano)
            or texto_unico(meta, "municipio_codigo_ibge") != "3170206" or municipio != "uberlandia"):
        raise formato_invalido()


def validar_edicao(diario, ano):
    publicacao = texto_unico(diario, "meta_diario/data_publicacao")
    if not re.fullmatch(r"\d{2}/\d{2}/\d{4}", publicacao):
        raise formato_invalido()
    try:
        data = datetime.strptime(publicacao, "%d/%m/%Y").date()
        origem = texto_unico(diario, "meta_diario/url_arquivo_original")
        url = urlsplit(origem)
        host = url.hostname or ""
        origem_oficial = host == "uberlandia.mg.gov.br" or host.endswith(".uberlandia.mg.gov.br")
        if (data.year != ano or not origem_oficial or url.scheme not in ("http", "https")
                or url.username or url.password or url.port not in (None, 80, 443) or not url.path):
            raise formato_invalido()
    except ValueError:
        raise formato_invalido() from None
    return data.isoformat(), origem, texto_unico(diario, "conteudo")


class LeituraXMLLimitada:
    def __init__(self, arquivo):
        self.arquivo = arquivo
        self.total = 0
        self.sufixo = b""

    def read(self, tamanho=-1):
        restante = LIMITE_XML_BYTES - self.total + 1
        bloco = self.arquivo.read(min(tamanho, restante) if tamanho >= 0 else restante)
        self.total += len(bloco)
        if self.total > LIMITE_XML_BYTES:
            raise excedeu_limite()
        trecho = (self.sufixo + bloco).upper()
        if b"<!DOCTYPE" in trecho or b"<!ENTITY" in trecho or b"\x00" in bloco:
            raise formato_invalido()
        self.sufixo = trecho[-16:]
        return bloco


def edicoes_xml(arquivo, ano):
    with zipfile.ZipFile(arquivo) as pacote:
        arquivos = pacote.infolist()
        if len(arquivos) != 1 or arquivos[0].filename != f"mguberlandia_3170206_{ano}.xml" or arquivos[0].flag_bits & 1:
            raise formato_invalido()
        if arquivos[0].file_size > LIMITE_XML_BYTES:
            raise excedeu_limite()
        with pacote.open(arquivos[0]) as xml:
            pilha, meta_valida, quantidade = [], False, 0
            for evento, elemento in ET.iterparse(LeituraXMLLimitada(xml), events=("start", "end")):
                if evento == "start":
                    pilha.append(elemento)
                    if len(pilha) == 1 and elemento.tag != "root":
                        raise formato_invalido()
                    continue
                caminho = [pai.tag for pai in pilha]
                if caminho == ["root", "meta"]:
                    if meta_valida:
                        raise formato_invalido()
                    validar_meta(elemento, ano)
                    meta_valida = True
                elif caminho == ["root", "diarios", "diario"]:
                    if not meta_valida:
                        raise formato_invalido()
                    quantidade += 1
                    if quantidade > LIMITE_EDICOES:
                        raise excedeu_limite()
                    yield validar_edicao(elemento, ano)
                    pilha[-2].remove(elemento)
                pilha.pop()
            if not meta_valida or not quantidade:
                raise formato_invalido()


def validar_ocorrencia(registro):
    if not isinstance(registro, (tuple, list)) or len(registro) != 7:
        raise formato_invalido()
    placa, ait, data, codigo, descricao, valor, local = registro
    if not isinstance(placa, str) or not PADRAO_PLACA.fullmatch(placa):
        raise formato_invalido()
    if not isinstance(ait, str) or not re.fullmatch(r"[A-Z0-9-]{1,100}", ait):
        raise formato_invalido()
    if not isinstance(data, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?", data):
        raise formato_invalido()
    try:
        datetime.strptime(data, "%Y-%m-%d %H:%M" if len(data) > 10 else "%Y-%m-%d")
    except ValueError:
        raise formato_invalido() from None
    if not isinstance(codigo, str) or not 1 <= len(codigo) <= 40:
        raise formato_invalido()
    if any(campo is not None and (not isinstance(campo, str) or len(campo) > 8192) for campo in (descricao, local)):
        raise formato_invalido()
    if valor is not None and (type(valor) is not int or not 0 <= valor <= 1000000000):
        raise formato_invalido()
    return tuple(registro)


def reconstruir_ano(conexao, ano, versao, pacote, extrair):
    with conexao:
        conexao.execute("BEGIN IMMEDIATE")
        atual = conexao.execute("SELECT versao, ultima_publicacao FROM anos WHERE ano=?", (ano,)).fetchone()
        if atual and atual[0] == versao and atual[1]:
            return False
        esperado = conexao.execute("SELECT versao FROM catalogo WHERE ano=?", (ano,)).fetchone()
        if not esperado or esperado[0] != versao:
            raise formato_invalido()
        conexao.execute("DELETE FROM ocorrencias WHERE ano=?", (ano,))
        conexao.execute("INSERT OR REPLACE INTO anos VALUES (?, ?, 0, ?, NULL)", (ano, versao, datetime.now(timezone.utc).isoformat()))
        edicoes, ocorrencias, ultima = 0, 0, ""
        for publicacao, origem, texto in edicoes_xml(pacote, ano):
            edicoes += 1
            ultima = max(ultima, publicacao)
            for registro in extrair(texto):
                ocorrencias += 1
                if ocorrencias > LIMITE_OCORRENCIAS:
                    raise excedeu_limite()
                valores = (ano, publicacao, origem) + validar_ocorrencia(registro)
                conexao.execute("INSERT INTO ocorrencias VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", valores)
        conexao.execute("UPDATE anos SET edicoes=?, ultima_publicacao=? WHERE ano=?", (edicoes, ultima, ano))
    return True


# Complemento: a publicação substitui apenas o recorte concluído, nunca os dados do ZIP.
def recortes_complementares(conexao, catalogo, inicio, fim, hoje):
    if not catalogo:
        return
    inicio = max(inicio, date(min(catalogo), 1, 1))
    fim = min(fim, hoje, FIM_PORTAL_ANTIGO)
    for ano in range(inicio.year, fim.year + 1):
        primeiro = max(inicio, date(ano, 1, 1))
        ultimo = min(fim, date(ano, 12, 31))
        if ano in catalogo:
            indexado = conexao.execute("SELECT ultima_publicacao FROM anos WHERE ano=?", (ano,)).fetchone()
            if not indexado or not indexado[0]:
                raise sem_indice()
            primeiro = max(primeiro, data_iso(indexado[0]) + timedelta(days=1))
        elif ano < max(catalogo):
            continue
        if primeiro <= ultimo:
            yield primeiro, ultimo


def validar_complemento(edicao, inicio, fim):
    if not isinstance(edicao, (tuple, list)) or len(edicao) != 3:
        raise formato_invalido()
    publicacao, origem, texto = edicao
    data = data_iso(publicacao)
    if not inicio <= data <= fim or not isinstance(texto, str) or not texto.strip():
        raise formato_invalido()
    prefixo = f"https://data.queridodiario.ok.org.br/3170206/{publicacao}/"
    if not isinstance(origem, str) or not re.fullmatch(re.escape(prefixo) + r"[0-9a-f]{40}\.pdf", origem):
        raise formato_invalido()
    return publicacao, origem, texto


def fingerprint_complemento(edicoes, inicio, fim):
    catalogo = [inicio.isoformat(), fim.isoformat(), sorted(edicoes)]
    return hashlib.sha256(json.dumps(catalogo, ensure_ascii=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def complementar_recorte(conexao, inicio, fim, hoje, complementar, extrair, preparar=None):
    parametros = (inicio.isoformat(), fim.isoformat())
    with conexao:
        conexao.execute("BEGIN IMMEDIATE")
        verificado = conexao.execute("""
            SELECT 1 FROM coberturas WHERE inicio<=? AND fim>=? AND verificado_em=? LIMIT 1
        """, parametros + (hoje.isoformat(),)).fetchone()
        if verificado:
            return False
        fingerprint = None
        if preparar is not None:
            edicoes, ler = preparar(inicio, fim)
            fingerprint = fingerprint_complemento(edicoes, inicio, fim)
            anterior = conexao.execute("SELECT fingerprint FROM coberturas WHERE inicio=? AND fim=?", parametros).fetchone()
            if anterior and anterior[0] == fingerprint:
                conexao.execute("UPDATE coberturas SET verificado_em=? WHERE inicio=? AND fim=?", (hoje.isoformat(),) + parametros)
                return False
        else:
            ler = lambda: complementar(inicio, fim)
        # Uma reconstrução parcial invalida assinaturas de recortes sobrepostos já armazenadas.
        conexao.execute("UPDATE coberturas SET fingerprint=NULL WHERE inicio<=? AND fim>=?", (fim.isoformat(), inicio.isoformat()))
        conexao.execute("DELETE FROM ocorrencias_complementares WHERE data_publicacao BETWEEN ? AND ?", parametros)
        quantidade = 0
        for numero, edicao in enumerate(ler(), 1):
            if numero > LIMITE_EDICOES:
                raise excedeu_limite()
            publicacao, origem, texto = validar_complemento(edicao, inicio, fim)
            for registro in extrair(texto):
                quantidade += 1
                if quantidade > LIMITE_OCORRENCIAS:
                    raise excedeu_limite()
                valores = (publicacao, origem) + validar_ocorrencia(registro)
                conexao.execute("INSERT INTO ocorrencias_complementares VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", valores)
        conexao.execute("""INSERT OR REPLACE INTO coberturas (inicio, fim, verificado_em, fingerprint)
            VALUES (?, ?, ?, ?)""", parametros + (hoje.isoformat(), fingerprint))
    return True


def sincronizar(arquivo, data_inicial, data_final, *, baixar=baixar_recurso, extrair=None,
                complementar=None, preparar_complemento=None, hoje=None):
    inicio, fim = validar_periodo(data_inicial, data_final)
    if extrair is None:
        from edital_uberlandia import ocorrencias_edital
        extrair = ocorrencias_edital
    if complementar is None and preparar_complemento is None:
        from complemento_uberlandia import preparar_edicoes_complementares
        preparar_complemento = preparar_edicoes_complementares
    hoje = hoje or datetime.now(timezone.utc).date()
    atualizados, recortes = 0, 0
    with contextlib.closing(abrir_indice(arquivo)) as conexao:
        catalogo = atualizar_catalogo(conexao, baixar, hoje)
        anos = sorted(ano for ano in catalogo if inicio.year <= ano <= fim.year)
        if not catalogo:
            raise sem_indice()
        for ano in anos:
            atual = conexao.execute("SELECT versao, ultima_publicacao FROM anos WHERE ano=?", (ano,)).fetchone()
            # hash_info é uma versão opaca do catálogo, não o MD5 do ZIP.
            if atual and atual[0] == catalogo[ano] and atual[1]:
                continue
            with baixar(url_agregado(ano), LIMITE_ZIP_BYTES) as pacote:
                pacote.seek(0, 2)
                if pacote.tell() > LIMITE_ZIP_BYTES:
                    raise excedeu_limite()
                pacote.seek(0)
                atualizados += reconstruir_ano(conexao, ano, catalogo[ano], pacote, extrair)
        periodos = list(recortes_complementares(conexao, catalogo, inicio, fim, hoje))
        if not anos and not periodos:
            raise sem_indice()
        for primeiro, ultimo in periodos:
            recortes += complementar_recorte(conexao, primeiro, ultimo, hoje, complementar, extrair, preparar_complemento)
    return {"anosAtualizados": atualizados, "recortesAtualizados": recortes}


def consultar(arquivo, data_inicial, data_final, placa):
    inicio, fim = validar_periodo(data_inicial, data_final)
    if not isinstance(placa, str) or not PADRAO_PLACA.fullmatch(placa):
        raise formato_invalido()
    caminho = Path(arquivo).resolve()
    if not caminho.is_file():
        raise sem_indice()
    with contextlib.closing(sqlite3.connect(caminho.as_uri() + "?mode=ro", uri=True, timeout=30)) as conexao:
        if conexao.execute("PRAGMA user_version").fetchone()[0] != 1:
            raise sem_indice()
        ano_indexado = conexao.execute("""
            SELECT 1 FROM anos WHERE ano BETWEEN ? AND ? AND edicoes > 0
            AND ultima_publicacao>=? LIMIT 1
        """, (inicio.year, fim.year, inicio.isoformat())).fetchone()
        cobertura = conexao.execute("SELECT 1 FROM coberturas WHERE inicio<=? AND fim>=? LIMIT 1", (fim.isoformat(), inicio.isoformat())).fetchone()
        if not ano_indexado and not cobertura:
            raise sem_indice()
        # As duas tabelas contêm somente SETTRAN; o ZIP atualizado prevalece sobre a mesma publicação/AIT.
        linhas = conexao.execute("""
            SELECT ait, data_infracao, codigo, descricao, valor_centavos, local FROM (
                SELECT ait, data_infracao, codigo, descricao, valor_centavos, local,
                    data_publicacao, rowid AS ordem, 0 AS tipo
                FROM ocorrencias WHERE placa=? AND data_publicacao BETWEEN ? AND ?
                UNION ALL
                SELECT ait, data_infracao, codigo, descricao, valor_centavos, local,
                    data_publicacao, rowid AS ordem, 1 AS tipo
                FROM ocorrencias_complementares AS complemento
                WHERE placa=? AND data_publicacao BETWEEN ? AND ?
                    AND NOT EXISTS (
                        SELECT 1 FROM ocorrencias AS agregado
                        WHERE agregado.placa=complemento.placa
                            AND agregado.data_publicacao=complemento.data_publicacao
                            AND agregado.ait=complemento.ait
                    )
            ) ORDER BY data_publicacao, tipo, ordem
        """, (placa, inicio.isoformat(), fim.isoformat()) * 2)
        return [{"identificador": ait, "dataHoraMulta": data, "codigo": codigo, "descricao": descricao,
                 "valor": centavos / 100 if centavos is not None else None, "local": local}
                for ait, data, codigo, descricao, centavos, local in linhas]


def main():
    try:
        if len(sys.argv) != 2 or sys.argv[1] not in ("sincronizar", "consultar"):
            raise formato_invalido()
        entrada = sys.stdin.buffer.read(65537)
        if len(entrada) > 65536:
            raise excedeu_limite()
        parametros = json.loads(entrada.decode("utf-8"))
        if not isinstance(parametros, dict) or not isinstance(parametros.get("arquivo"), str) or not parametros["arquivo"].strip():
            raise formato_invalido()
        argumentos = (parametros["arquivo"], parametros.get("dataInicial"), parametros.get("dataFinal"))
        resultado = sincronizar(*argumentos) if sys.argv[1] == "sincronizar" else consultar(*argumentos, parametros.get("placa"))
        sys.stdout.buffer.write((json.dumps(resultado, ensure_ascii=False) + "\n").encode("utf-8"))
        return 0
    except Exception as erro:
        falha = erro if isinstance(erro, ErroAcervo) else ErroAcervo("UBERLANDIA_ACERVO_UNAVAILABLE", "Não foi possível concluir a operação no acervo público de Uberlândia.")
        sys.stderr.buffer.write((json.dumps({"code": falha.codigo, "message": str(falha)}, ensure_ascii=False) + "\n").encode("utf-8"))
        return 1


if __name__ == "__main__":
    sys.exit(main())
