import unittest

from scripts.edital_uberlandia import ocorrencias_edital


AUTUACAO = """EDITAL DE NOTIFICAÇÃO DE AUTUAÇÃO POR INFRAÇÃO DE
TRÂNSITO N.º 010/2023"""
PENALIDADE = """EDITAL DE NOTIFICAÇÃO DE PENALIDADE POR INFRAÇÃO
DE TRÂNSITO Nº 011/2023"""
SETTRAN = """A Secretaria Municipal Trânsito e Transportes de Uberlândia -
SETTRAN, no uso das suas atribuições."""
CABECALHO = "Placa Nro. AIT Data Cód Infr/ Desdobr"
LEGENDA = "Infr / Desdobr Descrição da Infração"


class TestEditalUberlandia(unittest.TestCase):
    def test_autuacao_e_penalidade_aplicam_a_legenda_do_proprio_edital(self):
        texto = f"""{AUTUACAO}
{SETTRAN}
{CABECALHO}
TST1C34 AB00001001 29/02/2024 999-11
U BE R L A N DI A
Quarta-feira, 6 de março de 202456 Diário Oficial “O Município” Nº 100
TST-2334 AB00001002 01/03/2024 999-12
Códigos de Infração constantes desta publicação
{LEGENDA}
999-11 Primeira descrição fictícia
999-12 Segunda descrição de teste
{PENALIDADE}
{SETTRAN}
{CABECALHO}. Valor
TST1C34 AB00001001 29/02/2024 999-11 1.234,56
Códigos de Infração constantes desta publicação
{LEGENDA}
999-11 Descrição publicada na penalidade"""
        self.assertEqual(list(ocorrencias_edital(texto)), [
            ("TST1C34", "AB00001001", "2024-02-29", "999-11", "Primeira descrição fictícia", None, None),
            ("TST2334", "AB00001002", "2024-03-01", "999-12", "Segunda descrição de teste", None, None),
            ("TST1C34", "AB00001001", "2024-02-29", "999-11", "Descrição publicada na penalidade", 123456, None),
        ])

    def test_tabela_incompleta_nao_associa_ait_a_outra_placa(self):
        texto = f"""{PENALIDADE}
{SETTRAN}
{CABECALHO} Valor
TST1C34 AB00001001 29/02/2023 999-11 100,00
TST1C340 AB00001002 28/02/2023 999-11 100,00
TST1C34 AB00001003 28/02/2023 999-11 100.00
TST1C34 AB00001004 28/02/2023 999-11
TST1C34 AB00001005 28/02/2023 999-11 100,00 texto extra
TST1C34 AB00001006 28/02/2023 999-11 0,00"""
        self.assertEqual(list(ocorrencias_edital(texto)), [
            ("TST1C34", "AB00001006", "2023-02-28", "999-11", None, 0, None),
        ])

    def test_outra_secretaria_outro_edital_e_tabela_sem_titulo_nao_entram(self):
        linha = "TST1C34 AB00001001 29/02/2024 999-11"
        for texto in [
            f"{CABECALHO}\n{linha}",
            f"{AUTUACAO}\nSecretaria Municipal de Trânsito de Outro Município\n{CABECALHO}\n{linha}",
            f"{AUTUACAO}\n{SETTRAN}\nEDITAL DE LICITAÇÃO\n{CABECALHO}\n{linha}",
            f"{AUTUACAO}\n{SETTRAN}\nPORTARIA Nº 120/2024\n{CABECALHO}\n{linha}",
            f"{AUTUACAO}\n{SETTRAN}\n{CABECALHO}\nPORTARIA Nº 120/2024\n{linha}",
        ]:
            with self.subTest(texto=texto):
                self.assertEqual(list(ocorrencias_edital(texto)), [])

    def test_cabecalho_repetido_na_pagina_seguinte_conserva_apenas_o_mesmo_formato(self):
        texto = f"""{AUTUACAO}
{SETTRAN}
{CABECALHO}
TST1C34 AB00001001 01/03/2024 999-21
Diário Oficial “O Município” Nº 100
{CABECALHO}
TST1C35 AB00001002 01/03/2024 999-22
{CABECALHO} Valor
TST1C36 AB00001003 01/03/2024 999-23 80,00"""
        self.assertEqual([r[0] for r in ocorrencias_edital(texto)], ["TST1C34", "TST1C35"])

    def test_layout_antigo_associa_apenas_codigo_e_valor_que_seguem_a_mesma_linha(self):
        texto = f"""{PENALIDADE}
O Secretário Municipal de Trânsito e Transportes da Prefeitura Municipal
de Uberlândia e Autoridade de Trânsito deste Município
Placa Nro. AIT Data Hora
Local da
Infração
Cód
Infra /
Desdob.
Valor
TST1C34 I000001001 09/08/2017 11:21:15
RUA DE EXEMPLO
CENTRO
5002 / 0 130,16
TST1C35 I000001002 09/08/2017 11:30:02
RUA DE TESTE
TST1C36 I000001003 09/08/2017 11:32:00
LOCAL DE TESTE
5002 / 0 190,00
PORTARIA N° 345
TST1C39 I000001009 09/08/2017 11:32:00
5002 / 0 130,16"""
        self.assertEqual(list(ocorrencias_edital(texto)), [
            ("TST1C34", "I000001001", "2017-08-09 11:21", "5002/0", None, 13016, "RUA DE EXEMPLO CENTRO"),
            ("TST1C36", "I000001003", "2017-08-09 11:32", "5002/0", None, 19000, "LOCAL DE TESTE"),
        ])

    def test_layout_antigo_de_autuacao_tem_codigo_sem_valor(self):
        texto = f"""{AUTUACAO}
O Secretário Municipal de Trânsito e Transportes, na qualidade de Autoridade de Trânsito
junto à Secretaria Municipal de Trânsito e Transportes do Município
de Uberlândia
Placa Nro. AIT Data Hora Local da Infração
Cód
Infra/
Desdo-
bramento
TST1C34 I000001001 09/08/2017 11:21:15
TRECHO DE TESTE
5002 / 0
Códigos de Infração constantes desta publicação
Cód da
Infração /
Desdobra-
mento
Descrição da Infração
5002 / 0 Descrição de teste"""
        self.assertEqual(list(ocorrencias_edital(texto)), [
            ("TST1C34", "I000001001", "2017-08-09 11:21", "5002/0", "Descrição de teste", None, "TRECHO DE TESTE"),
        ])
