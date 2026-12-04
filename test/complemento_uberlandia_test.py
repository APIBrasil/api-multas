import importlib.util
import json
import sys
import threading
import time
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
if importlib.util.find_spec("complemento_uberlandia"):
    import complemento_uberlandia as complemento
else:
    complemento = None


TEXTO = ("DIÁRIO OFICIAL O MUNICÍPIO\nPoder Executivo de Uberlândia/MG\n"
         "Edição de teste, sem dados pessoais.\n" + "Publicação municipal de teste.\n" * 8)


def edicao(numero, publicacao="2025-12-04"):
    raiz = f"https://data.queridodiario.ok.org.br/3170206/{publicacao}/{numero:040x}"
    return {"territory_id": "3170206", "date": publicacao, "state_code": "MG",
            "territory_name": "Uberlândia", "edition": str(numero), "is_extra_edition": False,
            "url": raiz + ".pdf", "txt_url": raiz + ".txt", "excerpts": []}


class RedeSintetica:
    def __init__(self, paginas, textos=None):
        self.paginas = paginas
        self.textos = textos or {}
        self.chamadas = []

    def __call__(self, url, limite):
        self.chamadas.append(url)
        if url.startswith("https://api.queridodiario.org.br/gazettes?"):
            indice = int(parse_qs(urlsplit(url).query)["offset"][0])
            return json.dumps(self.paginas[indice]).encode()
        texto = self.textos.get(url, TEXTO)
        if isinstance(texto, Exception):
            raise texto
        return texto.encode() if isinstance(texto, str) else texto


class ComplementoUberlandiaTest(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(complemento, "Falta o leitor público do complemento de edições")

    def ler(self, rede, inicio=date(2025, 12, 1), fim=date(2025, 12, 31)):
        with patch.object(complemento, "_baixar_recurso", rede):
            return list(complemento.edicoes_complementares(inicio, fim))

    def test_percorre_todas_as_paginas_sem_consultar_placa_ou_termo(self):
        itens = [edicao(n) for n in range(1, 4)]
        rede = RedeSintetica({0: {"total_gazettes": 3, "gazettes": itens[:2]},
                             2: {"total_gazettes": 3, "gazettes": itens[2:]}})
        with patch.object(complemento, "TAMANHO_PAGINA", 2):
            resultados = self.ler(rede)
        self.assertEqual(resultados, [("2025-12-04", item["url"], TEXTO) for item in itens])
        consultas = [parse_qs(urlsplit(u).query) for u in rede.chamadas if "/gazettes?" in u]
        self.assertEqual(consultas, [
            {"territory_ids": ["3170206"], "published_since": ["2025-12-01"],
             "published_until": ["2025-12-31"], "size": ["2"], "offset": [str(offset)],
             "sort_by": ["ascending_date"]} for offset in (0, 2)])

    def test_preparacao_lista_uma_vez_e_so_baixa_textos_ao_consumir(self):
        item = edicao(1)
        rede = RedeSintetica({0: {"total_gazettes": 1, "gazettes": [item]}})
        with patch.object(complemento, "_baixar_recurso", rede):
            metadados, ler = complemento.preparar_edicoes_complementares(date(2025, 12, 1), date(2025, 12, 31))
            self.assertEqual(metadados, [("2025-12-04", item["url"], item["txt_url"])])
            self.assertEqual(len(rede.chamadas), 1)
            self.assertEqual(list(ler()), [("2025-12-04", item["url"], TEXTO)])
            self.assertEqual(list(ler()), [("2025-12-04", item["url"], TEXTO)])
        self.assertEqual(sum("/gazettes?" in url for url in rede.chamadas), 1)
        self.assertEqual(rede.chamadas.count(item["txt_url"]), 2)

    def test_preparacao_nao_libera_gerador_de_listagem_incompleta(self):
        rede = RedeSintetica({0: {"total_gazettes": 2, "gazettes": [edicao(1)]}})
        with patch.object(complemento, "_baixar_recurso", rede), self.assertRaises(complemento.ErroComplemento):
            complemento.preparar_edicoes_complementares(date(2025, 12, 1), date(2025, 12, 31))
        self.assertEqual(len(rede.chamadas), 1)

    def test_zero_confirmado_e_diferente_de_resposta_invalida(self):
        self.assertEqual(self.ler(RedeSintetica({0: {"total_gazettes": 0, "gazettes": []}})), [])
        for corpo in ({}, {"total_gazettes": 1, "gazettes": []}, {"total_gazettes": 0, "gazettes": [edicao(1)]}):
            with self.subTest(corpo=corpo), self.assertRaises(complemento.ErroComplemento):
                self.ler(RedeSintetica({0: corpo}))

    def test_falha_pagina_truncada_repetida_ou_total_alterado(self):
        for segunda in ({"total_gazettes": 3, "gazettes": []},
                        {"total_gazettes": 3, "gazettes": [edicao(1)]},
                        {"total_gazettes": 4, "gazettes": [edicao(3)]}):
            rede = RedeSintetica({0: {"total_gazettes": 3, "gazettes": [edicao(1), edicao(2)]}, 2: segunda})
            with self.subTest(segunda=segunda), patch.object(complemento, "TAMANHO_PAGINA", 2):
                with self.assertRaises(complemento.ErroComplemento):
                    self.ler(rede)

    def test_rejeita_url_externa_credenciais_query_ou_pdf_diferente(self):
        for campo, valor in (("txt_url", "https://example.org/arquivo.txt"),
                             ("txt_url", edicao(1)["txt_url"] + "?token=segredo"),
                             ("txt_url", edicao(1)["txt_url"].replace("https://", "https://user@")),
                             ("url", edicao(2)["url"]),
                             ("txt_url", edicao(1)["txt_url"].replace("3170206", "3147105"))):
            item = dict(edicao(1), **{campo: valor})
            rede = RedeSintetica({0: {"total_gazettes": 1, "gazettes": [item]}})
            with self.subTest(campo=campo, valor=valor), self.assertRaises(complemento.ErroComplemento):
                self.ler(rede)
            self.assertEqual(len(rede.chamadas), 1)

    def test_rejeita_metadados_de_outro_municipio_ou_data(self):
        for alteracao in ({"territory_id": "3147105"}, {"state_code": "SP"},
                          {"date": "2025-02-30"}, {"date": "2024-12-04"},
                          {"date": "2025-12-05"}, {"date": None}):
            with self.subTest(alteracao=alteracao), self.assertRaises(complemento.ErroComplemento):
                self.ler(RedeSintetica({0: {"total_gazettes": 1, "gazettes": [dict(edicao(1), **alteracao)]}}))

    def test_falha_de_download_nao_vira_lista_vazia(self):
        rede = RedeSintetica({0: {"total_gazettes": 1, "gazettes": [edicao(1)]}},
                             {edicao(1)["txt_url"]: TimeoutError("falha sintética")})
        with self.assertRaises(complemento.ErroComplemento) as falha:
            self.ler(rede)
        self.assertEqual(falha.exception.codigo, "UBERLANDIA_ACERVO_UNAVAILABLE")

    def test_rejeita_html_texto_vazio_e_edicao_de_outro_municipio(self):
        for texto in ("", "<html>" + TEXTO + "</html>", TEXTO.replace("Uberlândia", "Outra cidade"), b"\xff\xff"):
            rede = RedeSintetica({0: {"total_gazettes": 1, "gazettes": [edicao(1)]}},
                                 {edicao(1)["txt_url"]: texto})
            with self.subTest(texto=str(texto)[:20]), self.assertRaises(complemento.ErroComplemento):
                self.ler(rede)

    def test_limites_de_quantidade_e_bytes_falham_explicitamente(self):
        rede = RedeSintetica({0: {"total_gazettes": 2001, "gazettes": [edicao(1)]}})
        with self.assertRaises(complemento.ErroComplemento) as falha:
            self.ler(rede)
        self.assertEqual(falha.exception.codigo, "UBERLANDIA_ACERVO_LIMIT")
        rede = RedeSintetica({0: {"total_gazettes": 1, "gazettes": [edicao(1)]}})
        with patch.object(complemento, "LIMITE_TOTAL_BYTES", 10):
            with self.assertRaises(complemento.ErroComplemento):
                self.ler(rede)

    def test_nao_baixa_mais_de_tres_textos_em_paralelo(self):
        itens = [edicao(n) for n in range(1, 8)]
        rede = RedeSintetica({0: {"total_gazettes": 7, "gazettes": itens}})
        lock = threading.Lock()
        ativos = maximo = 0

        def baixar(url, limite):
            nonlocal ativos, maximo
            if "/gazettes?" in url:
                return rede(url, limite)
            with lock:
                ativos += 1
                maximo = max(maximo, ativos)
            time.sleep(0.01)
            try:
                return rede(url, limite)
            finally:
                with lock:
                    ativos -= 1

        self.assertEqual(len(self.ler(baixar)), 7)
        self.assertLessEqual(maximo, 3)

    def test_periodo_invalido_falha_antes_da_rede(self):
        for inicio, fim in ((date(2025, 12, 31), date(2025, 12, 1)), ("2025-12-01", date(2025, 12, 31))):
            with self.subTest(inicio=inicio), self.assertRaises(complemento.ErroComplemento):
                self.ler(lambda *_: self.fail("não deveria acessar rede"), inicio, fim)


if __name__ == "__main__":
    unittest.main()
