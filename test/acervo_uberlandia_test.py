import io
import json
import sqlite3
import sys
import tempfile
import threading
import traceback
import unittest
import zipfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import acervo_uberlandia as acervo
import complemento_uberlandia as complemento


def catalogo(versoes):
    return json.dumps({
        "state_code": "MG", "territory_id": "3170206",
        "aggregates": [
            {"state_code": "MG", "territory_id": "3170206", "year": str(ano),
             "file_path": f"data.queridodiario.ok.org.braggregates/MG/mguberlandia_3170206_{ano}.zip",
             "hash_info": versao}
            for ano, versao in versoes.items()
        ],
    }).encode()


def xml_edicoes(ano, edicoes, municipio="3170206", origem=None):
    diarios = []
    for publicacao, texto in edicoes:
        url = origem or f"https://docs.uberlandia.mg.gov.br/wp-content/uploads/{ano}/edicao.pdf"
        diarios.append(f"<diario><meta_diario><data_publicacao>{publicacao}</data_publicacao>"
                       f"<url_arquivo_original>{escape(url)}</url_arquivo_original></meta_diario>"
                       f"<conteudo>{escape(texto)}</conteudo></diario>")
    return (f"<root><meta><uf>MG</uf><ano_publicacao>{ano}</ano_publicacao>"
            f"<municipio>Uberlândia</municipio><municipio_codigo_ibge>{municipio}</municipio_codigo_ibge>"
            f"</meta><diarios>{''.join(diarios)}</diarios></root>").encode()


def zip_xml(ano, xml, nome=None):
    arquivo = io.BytesIO()
    with zipfile.ZipFile(arquivo, "w", zipfile.ZIP_DEFLATED) as pacote:
        pacote.writestr(nome or f"mguberlandia_3170206_{ano}.xml", xml)
    return arquivo.getvalue()


def extrair_sintetico(texto):
    for linha in texto.splitlines():
        placa, ait, data, codigo, descricao, valor, local = linha.split("|")
        yield placa, ait, data, codigo, descricao or None, int(valor) if valor else None, local or None


def linha(ait="AUTO001", placa="TST1C34", valor="13016", data="2022-12-01", local=""):
    return f"{placa}|{ait}|{data}|500-01|Descrição sintética|{valor}|{local}"


class RedeSintetica:
    def __init__(self, versoes, arquivos):
        self.versoes = versoes
        self.arquivos = arquivos
        self.chamadas = []

    def __call__(self, url, limite):
        self.chamadas.append(url)
        if url == acervo.CATALOGO_URL:
            return io.BytesIO(catalogo(self.versoes))
        return io.BytesIO(self.arquivos[url])


class ComplementoPlanejado:
    def __init__(self, edicoes):
        self.edicoes = edicoes
        self.listagens = []
        self.downloads = []

    def __call__(self, inicio, fim):
        self.listagens.append((inicio, fim))
        edicoes = [item for item in self.edicoes if inicio <= date.fromisoformat(item[0]) <= fim]

        def ler():
            for publicacao, pdf, texto in edicoes:
                self.downloads.append(pdf)
                if isinstance(texto, Exception):
                    raise texto
                yield publicacao, pdf, texto

        return [(publicacao, pdf, pdf[:-4] + ".txt") for publicacao, pdf, _ in edicoes], ler


def edicao_complementar(ait="CAUDA", hash="a", publicacao="2023-12-04"):
    return publicacao, f"https://data.queridodiario.ok.org.br/3170206/{publicacao}/{hash * 40}.pdf", linha(ait)


class AcervoUberlandiaTest(unittest.TestCase):
    def setUp(self):
        self.temporario = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporario.cleanup)
        self.arquivo = Path(self.temporario.name) / "acervo.sqlite"
        self.hoje = date(2026, 12, 4)

    def rede(self, versoes=None, edicoes=None):
        versoes = versoes or {2023: "versao-opaca"}
        edicoes = edicoes or {ano: [(f"02/01/{ano}", linha())] for ano in versoes}
        return RedeSintetica(versoes, {
            acervo.url_agregado(ano): zip_xml(ano, xml_edicoes(ano, conteudo))
            for ano, conteudo in edicoes.items()
        })

    def sincronizar(self, rede, inicio="2023-01-01", fim="2023-12-31", hoje=None, extrair=extrair_sintetico, complementar=lambda *_: [], preparar=None):
        return acervo.sincronizar(self.arquivo, inicio, fim, baixar=rede, extrair=extrair,
                                 complementar=complementar, preparar_complemento=preparar, hoje=hoje or self.hoje)

    def consultar(self, inicio="2023-01-01", fim="2023-12-31", placa="TST1C34"):
        return acervo.consultar(self.arquivo, inicio, fim, placa)

    def test_indexa_so_anos_solicitados_e_filtra_pela_data_da_publicacao(self):
        rede = self.rede({2022: "a", 2023: "b", 2024: "c"}, {
            2022: [("05/01/2022", linha("ANTIGO"))],
            2023: [("10/02/2023", linha("ANTES")), ("15/07/2023", linha("ALVO", data="2020-01-01")),
                   ("15/07/2023", linha("OUTRO", placa="OUT0A00"))],
            2024: [("02/01/2024", linha("SEGUINTE", valor="", data="2023-12-01 09:30", local="Via de teste"))],
        })
        self.sincronizar(rede, "2023-07-01", "2024-01-31")
        self.assertEqual(rede.chamadas, [acervo.CATALOGO_URL, acervo.url_agregado(2023), acervo.url_agregado(2024)])
        encontrados = self.consultar("2023-07-01", "2024-01-31")
        self.assertEqual([item["identificador"] for item in encontrados], ["ALVO", "SEGUINTE"])
        self.assertEqual(encontrados[0]["dataHoraMulta"], "2020-01-01")
        self.assertEqual(encontrados[0]["valor"], 130.16)
        self.assertIsNone(encontrados[1]["valor"])
        self.assertEqual(encontrados[1]["dataHoraMulta"], "2023-12-01 09:30")
        self.assertEqual(encontrados[1]["local"], "Via de teste")
        self.assertEqual(set(encontrados[0]), {"identificador", "dataHoraMulta", "codigo", "descricao", "valor", "local"})

    def test_catalogo_diario_e_versao_opaca_evitam_downloads_repetidos(self):
        rede = self.rede()
        self.sincronizar(rede)
        self.sincronizar(rede)
        self.sincronizar(rede, hoje=date(2026, 12, 5))
        self.assertEqual(rede.chamadas.count(acervo.CATALOGO_URL), 2)
        self.assertEqual(rede.chamadas.count(acervo.url_agregado(2023)), 1)
        self.assertEqual(len(self.consultar()), 1)

    def test_nova_versao_substitui_ano_inteiro_sem_apagar_outros_anos(self):
        self.sincronizar(self.rede({2023: "a", 2024: "b"}), "2023-01-01", "2024-12-31")
        nova = self.rede({2023: "c", 2024: "b"}, {2023: [("01/08/2023", linha("NOVO"))]})
        self.sincronizar(nova, "2023-01-01", "2024-12-31", hoje=date(2026, 12, 5))
        self.assertEqual([x["identificador"] for x in self.consultar()], ["NOVO"])
        self.assertEqual(len(self.consultar("2024-01-01", "2024-12-31")), 1)
        self.assertNotIn(acervo.url_agregado(2024), nova.chamadas)

    def test_falha_durante_reconstrucao_preserva_ano_e_versao_anteriores(self):
        self.sincronizar(self.rede())
        nova = self.rede({2023: "nova"}, {2023: [("01/03/2023", linha("NOVO")), ("02/03/2023", linha("FALHA"))]})

        def extrair(texto):
            if "FALHA" in texto:
                raise ValueError("Erro sintético com dados que não devem aparecer na CLI")
            return extrair_sintetico(texto)

        with self.assertRaises(Exception):
            self.sincronizar(nova, hoje=date(2026, 12, 5), extrair=extrair)
        self.assertEqual([x["identificador"] for x in self.consultar()], ["AUTO001"])
        self.sincronizar(nova, hoje=date(2026, 12, 5))
        self.assertEqual([x["identificador"] for x in self.consultar()], ["NOVO", "FALHA"])

    def test_falha_remota_preserva_consulta_local(self):
        self.sincronizar(self.rede())
        with self.assertRaises(Exception):
            self.sincronizar(lambda *_: (_ for _ in ()).throw(OSError("Sem rede")), hoje=date(2026, 12, 5))
        self.assertEqual(len(self.consultar()), 1)

    def test_base_ausente_e_ano_ausente_nao_sao_lista_vazia(self):
        with self.assertRaises(acervo.ErroAcervo):
            self.consultar()
        self.assertFalse(self.arquivo.exists())
        self.sincronizar(self.rede())
        with self.assertRaises(acervo.ErroAcervo):
            self.consultar("2024-01-01", "2024-12-31")
        self.assertEqual(self.consultar(placa="OUT0A00"), [])

    def test_indice_confirmado_sem_autos_admite_resultado_vazio(self):
        self.sincronizar(self.rede(), extrair=lambda _: [])
        self.assertEqual(self.consultar(), [])

    def test_rejeita_municipio_ano_data_e_origem_incorretos_sem_perder_cache(self):
        self.sincronizar(self.rede())
        casos = [
            xml_edicoes(2023, [("01/01/2023", linha())], municipio="0000000"),
            xml_edicoes(2024, [("01/01/2024", linha())]),
            xml_edicoes(2023, [("31/02/2023", linha())]),
            xml_edicoes(2023, [("01/01/2024", linha())]),
            xml_edicoes(2023, [("01/01/2023", linha())], origem="https://uberlandia.mg.gov.br.exemplo.invalid/a.pdf"),
        ]
        for xml in casos:
            with self.subTest(xml=xml[:50]):
                rede = self.rede({2023: "alterada"})
                rede.arquivos[acervo.url_agregado(2023)] = zip_xml(2023, xml)
                with self.assertRaises(acervo.ErroAcervo):
                    self.sincronizar(rede, hoje=date(2026, 12, 5))
                self.assertEqual(len(self.consultar()), 1)

    def test_rejeita_catalogo_de_outro_municipio_e_url_adulterada(self):
        for campo, valor in [("territory_id", "0000000"), ("file_path", "https://exemplo.invalid/2023.zip")]:
            dados = json.loads(catalogo({2023: "v"}))
            dados["aggregates"][0][campo] = valor
            with self.subTest(campo=campo), self.assertRaises(acervo.ErroAcervo):
                self.sincronizar(lambda *_: io.BytesIO(json.dumps(dados).encode()))

    def test_rejeita_zip_fora_do_formato_e_xml_com_entidades(self):
        xml = xml_edicoes(2023, [("01/01/2023", linha())])
        casos = [zip_xml(2023, xml, "../arquivo.xml"), zip_xml(2023, b'<!DOCTYPE root [<!ENTITY x "x">]>' + xml)]
        for pacote in casos:
            rede = self.rede()
            rede.arquivos[acervo.url_agregado(2023)] = pacote
            with self.subTest(pacote=len(pacote)), self.assertRaises(acervo.ErroAcervo):
                self.sincronizar(rede)

    def test_limite_descompactado_impede_indexacao_incompleta(self):
        with patch.object(acervo, "LIMITE_XML_BYTES", 10), self.assertRaises(acervo.ErroAcervo):
            self.sincronizar(self.rede())
        with self.assertRaises(acervo.ErroAcervo):
            self.consultar()

    def test_concorrencia_na_mesma_versao_nao_duplica_ano(self):
        barreira = threading.Barrier(2)
        rede = self.rede()

        def baixar(url, limite):
            if url != acervo.CATALOGO_URL:
                barreira.wait(timeout=10)
            return rede(url, limite)

        with ThreadPoolExecutor(max_workers=2) as executor:
            futuros = [executor.submit(self.sincronizar, baixar) for _ in range(2)]
            falhas = []
            for futuro in futuros:
                try:
                    futuro.result(timeout=15)
                except Exception as erro:
                    falhas.append("".join(traceback.format_exception(erro)))
        self.assertEqual(falhas, [], "Ambas as sincronizações devem chegar à barreira e concluir: " + "\n".join(falhas))
        self.assertEqual(len(self.consultar()), 1)

    def test_inicializacao_a_frio_concorrente_cria_banco_sem_sqlite_busy(self):
        falhas = []
        with ThreadPoolExecutor(max_workers=2) as executor:
            for tentativa in range(20):
                arquivo = Path(self.temporario.name) / f"inicio-{tentativa}.sqlite"
                barreira = threading.Barrier(2)

                def abrir():
                    barreira.wait(timeout=10)
                    with closing(acervo.abrir_indice(arquivo)) as conexao:
                        return conexao.execute("PRAGMA journal_mode").fetchone()[0]

                futuros = [executor.submit(abrir) for _ in range(2)]
                for futuro in futuros:
                    try:
                        self.assertEqual(futuro.result(timeout=15), "wal")
                    except Exception as erro:
                        falhas.append(f"Tentativa {tentativa}: " + "".join(traceback.format_exception(erro)))
        self.assertEqual(falhas, [], "\n".join(falhas))

    def test_wal_repete_somente_sqlite_busy_e_tem_limite(self):
        busy = sqlite3.OperationalError("Bloqueio sintético")
        busy.sqlite_errorcode = getattr(sqlite3, "SQLITE_BUSY", 5)
        cursor = Mock()
        cursor.fetchone.return_value = ("wal",)
        conexao = Mock()
        conexao.execute.side_effect = [busy, busy, cursor]
        with patch.object(acervo.time, "sleep") as pausa:
            acervo.habilitar_wal(conexao)
        self.assertEqual(conexao.execute.call_count, 3)
        self.assertEqual(pausa.call_count, 2)

        conexao = Mock()
        conexao.execute.side_effect = busy
        with patch.object(acervo.time, "sleep") as pausa, self.assertRaises(sqlite3.OperationalError):
            acervo.habilitar_wal(conexao)
        self.assertEqual(conexao.execute.call_count, acervo.TENTATIVAS_WAL)
        self.assertEqual(pausa.call_count, acervo.TENTATIVAS_WAL - 1)

        for codigo in (getattr(sqlite3, "SQLITE_LOCKED", 6), getattr(sqlite3, "SQLITE_READONLY", 8)):
            erro = sqlite3.OperationalError("database is locked")
            erro.sqlite_errorcode = codigo
            conexao = Mock()
            conexao.execute.side_effect = erro
            with self.subTest(codigo=codigo), patch.object(acervo.time, "sleep") as pausa:
                with self.assertRaises(sqlite3.OperationalError):
                    acervo.habilitar_wal(conexao)
                self.assertEqual(conexao.execute.call_count, 1)
                pausa.assert_not_called()

    def test_wal_python310_aceita_somente_mensagem_nativa_exata_sem_codigo(self):
        conexao = Mock()
        conexao.execute.side_effect = [sqlite3.OperationalError("database is locked"), Mock()]
        with patch.dict(sqlite3.__dict__) as atributos, patch.object(acervo.time, "sleep") as pausa:
            atributos.pop("SQLITE_BUSY", None)
            acervo.habilitar_wal(conexao)
        self.assertEqual(conexao.execute.call_count, 2)
        self.assertEqual(pausa.call_count, 1)

        for mensagem in ("database table is locked", "database is locked after retry", "database is locked\n", "DATABASE IS LOCKED"):
            conexao = Mock()
            conexao.execute.side_effect = sqlite3.OperationalError(mensagem)
            with self.subTest(mensagem=mensagem), patch.object(acervo.time, "sleep") as pausa:
                with self.assertRaises(sqlite3.OperationalError):
                    acervo.habilitar_wal(conexao)
                self.assertEqual(conexao.execute.call_count, 1)
                pausa.assert_not_called()

    def test_validacao_de_entrada_precede_rede_e_consulta(self):
        for inicio, fim in [("2023-02-30", "2023-03-01"), ("2024-01-01", "2023-01-01")]:
            with self.subTest(inicio=inicio), self.assertRaises(acervo.ErroAcervo):
                self.sincronizar(self.rede(), inicio, fim)
        for placa in ["tst1c34", "TST-1C34", "TST1C340", "' OR 1=1"]:
            with self.subTest(placa=placa), self.assertRaises(acervo.ErroAcervo):
                self.consultar(placa=placa)

    def test_complemento_segue_ultima_edicao_sem_repetir_zip_e_atualiza_diariamente(self):
        rede = self.rede(edicoes={2023: [("21/07/2023", linha())]})
        acessos = []

        def complementar(inicio, fim):
            acessos.append((inicio, fim))
            return [("2023-12-04", "https://data.queridodiario.ok.org.br/3170206/2023-12-04/" + "a" * 40 + ".pdf", linha("CAUDA"))]

        self.sincronizar(rede, complementar=complementar)
        self.sincronizar(rede, complementar=complementar)
        self.sincronizar(rede, complementar=complementar, hoje=date(2026, 12, 5))
        self.assertEqual(acessos, [(date(2023, 7, 22), date(2023, 12, 31))] * 2)
        self.assertEqual([x["identificador"] for x in self.consultar()], ["AUTO001", "CAUDA"])
        self.assertEqual(rede.chamadas.count(acervo.url_agregado(2023)), 1)

    def test_ano_posterior_sem_zip_usa_so_complemento_ate_limite_do_portal_antigo(self):
        rede = self.rede()
        acessos = []

        def complementar(inicio, fim):
            acessos.append((inicio, fim))
            return []

        self.sincronizar(rede, "2026-02-01", "2026-12-31", complementar=complementar)
        self.assertEqual(acessos, [(date(2026, 2, 1), date(2026, 9, 30))])
        self.assertEqual(rede.chamadas, [acervo.CATALOGO_URL])
        self.assertEqual(self.consultar("2026-02-01", "2026-09-30"), [])
        with self.assertRaises(acervo.ErroAcervo):
            self.consultar("2026-10-01", "2026-12-31")

    def test_complemento_nao_busca_antes_do_acervo_nem_apos_hoje(self):
        acessos = []
        rede = self.rede()
        self.sincronizar(rede, "2022-01-01", "2024-12-31", hoje=date(2024, 3, 1),
                         complementar=lambda inicio, fim: acessos.append((inicio, fim)) or [])
        self.assertEqual(acessos, [(date(2023, 1, 3), date(2023, 12, 31)), (date(2024, 1, 1), date(2024, 3, 1))])

    def test_falha_do_txt_preserva_zip_atualizado_e_complemento_anterior(self):
        pdf = "https://data.queridodiario.ok.org.br/3170206/2023-12-04/" + "a" * 40 + ".pdf"
        self.sincronizar(self.rede(), complementar=lambda *_: [("2023-12-04", pdf, linha("CAUDA"))])

        def complementar(*_):
            yield "2023-12-04", pdf, linha("INCOMPLETO")
            raise OSError("Falha sintética no TXT")

        rede = self.rede({2023: "nova"}, {2023: [("01/03/2023", linha("ZIPNOVO"))]})
        with self.assertRaises(OSError):
            self.sincronizar(rede, hoje=date(2026, 12, 5), complementar=complementar)
        self.assertEqual([x["identificador"] for x in self.consultar()], ["ZIPNOVO", "CAUDA"])

    def test_versao_corrigida_no_zip_prevalece_sem_apagar_edicoes_exclusivas_do_complemento(self):
        publicacao, pdf, _ = edicao_complementar()
        texto = "\n".join([
            linha("COINCIDE", valor="13016", local="Local antigo"),
            linha("EXCLUSIVO", valor="20000"),
            linha("COINCIDE", placa="OUT0A00", valor="22222"),
        ])
        outra_data, outro_pdf, _ = edicao_complementar(publicacao="2023-12-05")
        plano = ComplementoPlanejado([(publicacao, pdf, texto),
                                     (outra_data, outro_pdf, linha("COINCIDE", valor="14000"))])
        self.sincronizar(self.rede(), preparar=plano)
        atualizado = self.rede({2023: "zip-corrigido"}, {
            2023: [("04/12/2023", linha("COINCIDE", valor="9523", data="2023-11-20"))],
        })
        self.sincronizar(atualizado, preparar=plano, hoje=date(2026, 12, 5))

        encontrados = self.consultar("2023-12-04", "2023-12-04")
        self.assertEqual([x["identificador"] for x in encontrados], ["COINCIDE", "EXCLUSIVO"])
        self.assertEqual(encontrados[0], {"identificador": "COINCIDE", "dataHoraMulta": "2023-11-20",
                         "codigo": "500-01", "descricao": "Descrição sintética", "valor": 95.23, "local": None})
        self.assertEqual(encontrados[1]["valor"], 200)
        self.assertEqual(self.consultar("2023-12-04", "2023-12-04", "OUT0A00")[0]["valor"], 222.22)
        self.assertEqual(self.consultar("2023-12-05", "2023-12-05")[0]["valor"], 140)

    def test_complemento_rejeita_data_ou_origem_que_nao_corresponde_ao_recorte(self):
        for publicacao, pdf in [
            ("2022-12-31", "https://data.queridodiario.ok.org.br/3170206/2022-12-31/" + "a" * 40 + ".pdf"),
            ("2023-02-01", "https://exemplo.invalid/a.pdf"),
            ("2023-02-01", "https://data.queridodiario.ok.org.br/0000000/2023-02-01/" + "a" * 40 + ".pdf"),
        ]:
            with self.subTest(pdf=pdf), self.assertRaises(acervo.ErroAcervo):
                self.sincronizar(self.rede(), complementar=lambda *_: [(publicacao, pdf, linha("INVALIDO"))])
        self.assertEqual([x["identificador"] for x in self.consultar()], ["AUTO001"])

    def test_zip_parcial_nao_confirma_vazio_de_periodo_posterior_nao_verificado(self):
        rede = self.rede(edicoes={2023: [("21/07/2023", linha())]})
        with self.assertRaises(OSError):
            self.sincronizar(rede, complementar=lambda *_: (_ for _ in ()).throw(OSError("Sem TXT")))
        with self.assertRaises(acervo.ErroAcervo):
            self.consultar("2023-12-20", "2023-12-20")
        self.assertEqual(len(self.consultar("2023-01-01", "2023-07-21")), 1)

    def test_catalogo_complementar_identico_no_dia_seguinte_nao_repete_txt(self):
        plano = ComplementoPlanejado([edicao_complementar("CAUDA1"), edicao_complementar("CAUDA2", "b")])
        rede = self.rede()
        self.sincronizar(rede, preparar=plano)
        plano.edicoes.reverse()
        self.sincronizar(rede, preparar=plano, hoje=date(2026, 12, 5))
        self.assertEqual(len(plano.listagens), 2)
        self.assertEqual(len(plano.downloads), 2)
        self.assertEqual([x["identificador"] for x in self.consultar()], ["AUTO001", "CAUDA1", "CAUDA2"])
        self.sincronizar(rede, preparar=plano, hoje=date(2026, 12, 5))
        self.assertEqual(len(plano.listagens), 2)

    def test_subperiodo_verificado_hoje_nao_repete_catalogo_nem_txt(self):
        plano = ComplementoPlanejado([edicao_complementar()])
        rede = self.rede()
        self.sincronizar(rede, preparar=plano)
        self.sincronizar(rede, "2023-12-01", "2023-12-10", preparar=plano)
        self.assertEqual(len(plano.listagens), 1)
        self.assertEqual(len(plano.downloads), 1)
        self.assertEqual([x["identificador"] for x in self.consultar("2023-12-01", "2023-12-10")], ["CAUDA"])

    def test_catalogo_alterado_com_mesma_quantidade_reconstroi_recorte(self):
        plano = ComplementoPlanejado([edicao_complementar("ANTIGO")])
        rede = self.rede()
        self.sincronizar(rede, preparar=plano)
        plano.edicoes = [edicao_complementar("NOVO", "b")]
        self.sincronizar(rede, preparar=plano, hoje=date(2026, 12, 5))
        self.assertEqual(len(plano.downloads), 2)
        self.assertEqual([x["identificador"] for x in self.consultar()], ["AUTO001", "NOVO"])

    def test_falha_de_txt_novo_preserva_registros_e_fingerprint_anterior(self):
        plano = ComplementoPlanejado([edicao_complementar("ANTIGO")])
        rede = self.rede()
        self.sincronizar(rede, preparar=plano)
        plano.edicoes = [edicao_complementar("NOVO", "b"), (*edicao_complementar("FALHA", "c")[:2], OSError("Falha no TXT"))]
        with self.assertRaises(OSError):
            self.sincronizar(rede, preparar=plano, hoje=date(2026, 12, 5))
        self.assertEqual([x["identificador"] for x in self.consultar()], ["AUTO001", "ANTIGO"])
        plano.edicoes = [edicao_complementar("ANTIGO")]
        anteriores = len(plano.downloads)
        self.sincronizar(rede, preparar=plano, hoje=date(2026, 12, 5))
        self.assertEqual(len(plano.downloads), anteriores)

    def test_migracao_adiciona_fingerprint_sem_perder_cobertura_ou_ocorrencias(self):
        publicacao, pdf, _ = edicao_complementar()
        with closing(sqlite3.connect(self.arquivo)) as conexao, conexao:
            conexao.executescript("""
                CREATE TABLE coberturas (inicio TEXT NOT NULL, fim TEXT NOT NULL,
                    verificado_em TEXT NOT NULL, PRIMARY KEY (inicio, fim));
                CREATE TABLE ocorrencias_complementares (data_publicacao TEXT NOT NULL, origem TEXT NOT NULL,
                    placa TEXT NOT NULL, ait TEXT NOT NULL, data_infracao TEXT NOT NULL, codigo TEXT NOT NULL,
                    descricao TEXT, valor_centavos INTEGER, local TEXT);
            """)
            conexao.execute("INSERT INTO coberturas VALUES (?, ?, ?)", ("2023-01-03", "2023-12-31", "2026-12-03"))
            conexao.execute("INSERT INTO ocorrencias_complementares VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                            (publicacao, pdf, "TST1C34", "CAUDA", "2022-12-01", "500-01", None, None, None))
        conexao = acervo.abrir_indice(self.arquivo)
        try:
            self.assertIsNone(conexao.execute("SELECT fingerprint FROM coberturas").fetchone()[0])
        finally:
            conexao.close()
        self.assertEqual([x["identificador"] for x in self.consultar()], ["CAUDA"])
        plano = ComplementoPlanejado([edicao_complementar()])
        self.sincronizar(self.rede(), preparar=plano)
        self.sincronizar(self.rede(), preparar=plano, hoje=date(2026, 12, 5))
        self.assertEqual(len(plano.downloads), 1)

    def test_reconstruir_subperiodo_invalida_fingerprint_do_recorte_maior(self):
        anteriores = [edicao_complementar("ANTIGO"), edicao_complementar("SETEMBRO", "b", "2023-09-04")]
        plano = ComplementoPlanejado(anteriores)
        rede = self.rede()
        self.sincronizar(rede, preparar=plano)
        plano.edicoes = [edicao_complementar("NOVO", "c")]
        self.sincronizar(rede, "2023-12-01", "2023-12-10", preparar=plano, hoje=date(2026, 12, 5))
        plano.edicoes = anteriores
        self.sincronizar(rede, preparar=plano, hoje=date(2026, 12, 5))
        self.assertEqual(len(plano.downloads), 5)
        self.assertEqual([x["identificador"] for x in self.consultar()], ["AUTO001", "SETEMBRO", "ANTIGO"])

    def test_fluxo_padrao_prepara_catalogo_uma_vez_e_aproveita_fingerprint(self):
        plano = ComplementoPlanejado([edicao_complementar()])
        rede = self.rede()
        with patch.object(complemento, "preparar_edicoes_complementares", plano):
            self.sincronizar(rede, complementar=None)
            self.sincronizar(rede, complementar=None, hoje=date(2026, 12, 5))
        self.assertEqual(len(plano.listagens), 2)
        self.assertEqual(len(plano.downloads), 1)

    def executar_cli(self, comando, parametros):
        saida, erros = io.BytesIO(), io.BytesIO()
        entrada = io.BytesIO(json.dumps(parametros, ensure_ascii=False).encode("utf-8"))
        with patch.object(sys, "argv", ["acervo_uberlandia.py", comando]), \
                patch.object(sys, "stdin", SimpleNamespace(buffer=entrada)), \
                patch.object(sys, "stdout", SimpleNamespace(buffer=saida)), \
                patch.object(sys, "stderr", SimpleNamespace(buffer=erros)):
            codigo = acervo.main()
        return codigo, saida.getvalue(), erros.getvalue()

    def test_cli_consulta_json_utf8_sem_perder_descricao(self):
        self.sincronizar(self.rede())
        codigo, saida, erros = self.executar_cli("consultar", {"arquivo": str(self.arquivo),
            "dataInicial": "2023-01-01", "dataFinal": "2023-12-31", "placa": "TST1C34"})
        self.assertEqual(codigo, 0)
        self.assertEqual(erros, b"")
        self.assertEqual(json.loads(saida.decode("utf-8"))[0]["descricao"], "Descrição sintética")

    def test_cli_sincronizar_nao_expoe_parametros_nem_falhas_brutas(self):
        parametros = {"arquivo": str(self.arquivo), "dataInicial": "2023-01-01", "dataFinal": "2023-12-31", "placa": "TST1C34"}
        with patch.object(acervo, "sincronizar", return_value={"anosAtualizados": 1, "recortesAtualizados": 1}):
            codigo, saida, erros = self.executar_cli("sincronizar", parametros)
        self.assertEqual((codigo, erros), (0, b""))
        self.assertEqual(json.loads(saida), {"anosAtualizados": 1, "recortesAtualizados": 1})
        with patch.object(acervo, "sincronizar", side_effect=ValueError("SEGREDO TST1C34")):
            codigo, saida, erros = self.executar_cli("sincronizar", parametros)
        self.assertEqual((codigo, saida), (1, b""))
        self.assertNotIn(b"SEGREDO", erros)
        self.assertNotIn(b"TST1C34", erros)
        self.assertEqual(json.loads(erros)["code"], "UBERLANDIA_ACERVO_UNAVAILABLE")


if __name__ == "__main__":
    unittest.main()
