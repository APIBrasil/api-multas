# API de Multas Brasil

API open source para consultar multas por placa e Renavam em fontes públicas brasileiras. Retorna JSON, relatório PDF e replay da consulta por 24 horas. A rota nacional usa fontes gratuitas, sem contratar APIs, proxies ou resolução de CAPTCHA.

## Estados com consulta comprovada

Verificação em **07/12/2026**. A tabela descreve as fontes integradas nesta aplicação; a UF identifica a jurisdição da fonte, não limita onde o veículo está registrado.

- ✅ **Comprovado:** fonte integrada retornou autos identificados em consulta real
- 🟡 **Limitado:** integração parcial, histórico sem positivo real validado ou apenas resultado negativo comprovado
- ⚪ **Não comprovado:** sem consulta integrada validada; não significa que o portal oficial esteja fora do ar

**O check não representa cobertura integral do estado nem comprova dívida atual.** Consulte o alcance de cada fonte:

| UF | Estado | Status | Fonte e alcance comprovado |
| --- | --- | --- | --- |
| AM | Amazonas | ✅ Ok | IMMU Manaus: duas consultas retornaram 5 e 7 autos municipais. Saldo atual desconhecido. |
| CE | Ceará | ✅ Ok | Detran-CE: consulta real retornou 10 autos com identidade conferida. |
| GO | Goiás | ✅ Ok | Goinfra: um auto histórico confirmado em PDF e ausência de edital em outra amostra. Sem saldo atual. |
| PE | Pernambuco | ✅ Histórico | DER-PE: dois autos confirmados pela rede no período de 19/11/2026; houve timeout em outra tentativa. Até três PDFs por consulta, sem saldo atual. |
| RR | Roraima | ✅ Histórico municipal | Diário de Boa Vista: três autos confirmados em publicações de 2018. Sem saldo atual. |
| SC | Santa Catarina | ✅ Por órgão | SIE/CPMR: um auto real identificado. Cobertura de rodovias estaduais; valor e saldo não informados. |
| BA | Bahia | 🟡 Limitado | SIT-BA: cinco negativos com veículo identificado. Resultados com autos ainda não são interpretados. |
| ES | Espírito Santo | 🟡 Limitado | DER-ES: negativos reais; formato positivo testado apenas com resposta simulada. |
| MG | Minas Gerais | 🟡 Por fonte | DER e Diário responderam sem ocorrências nos recortes testados. Extrato estadual exige Gov.br. |
| SP | São Paulo | 🟡 Histórico | Santos integrado para publicações de 2020 a 14/08/2023; consulta positiva real ainda não comprovada. |
| AC | Acre | ⚪ Não | Editais de Rio Branco pesquisados; integração pendente. |
| AL | Alagoas | ⚪ Não | Coletor legado não validado; editais públicos catalogados. |
| AP | Amapá | ⚪ Não | Documentos públicos pesquisados; integração pendente. |
| DF | Distrito Federal | ⚪ Não | Catálogo DER com listas de placas/AIT confirmado; integração pendente. |
| MA | Maranhão | ⚪ Não | Busca pública de editais encontrada; positivo e integração pendentes. |
| MS | Mato Grosso do Sul | ⚪ Não | Coletor legado não validado; documentos públicos pesquisados. |
| MT | Mato Grosso | ⚪ Não | Sem coletor validado; decisões da Sinfra pesquisadas. |
| PA | Pará | ⚪ Não | Coletor legado depende de serviço pago e não foi validado. |
| PB | Paraíba | ⚪ Não | Consulta bloqueada por verificação; editais municipais catalogados. |
| PI | Piauí | ⚪ Não | Legado não validado; alternativa automática por placa ainda não comprovada. |
| PR | Paraná | ⚪ Não | Endpoint legado nega acesso; extrato completo exige identificação. [Diagnóstico e alternativas](docs/detran-pr.md). |
| RJ | Rio de Janeiro | ⚪ Não | Editais do Rio pesquisados; integração pendente. |
| RN | Rio Grande do Norte | ⚪ Não | Editais de Caicó pesquisados; integração pendente. |
| RO | Rondônia | ⚪ Não | Editais de Porto Velho pesquisados; integração pendente. |
| RS | Rio Grande do Sul | ⚪ Não | Acervo público de editais confirmado; integração pendente. |
| SE | Sergipe | ⚪ Não | Coletor legado falhou; alternativa automática por placa ainda não comprovada. |
| TO | Tocantins | ⚪ Não | Coletor legado não extrai multas; documentos públicos pesquisados. |

A [auditoria das 27 UFs](docs/cobertura-nacional.md) detalha as consultas, os bloqueios e as evidências. Rotas legadas podem retornar erros dentro de HTTP 200; o código HTTP sozinho não comprova sucesso.

O [pente fino nacional](docs/pente-fino-nacional.md) registra a pesquisa dos três agentes, endpoints, repositórios examinados e exemplos das novas fontes em `POST /multas/nacional`.

## Fontes gratuitas e contribuição

O [catálogo de 62 entradas](scripts/dados/fontes-gratuitas.json) reúne alternativas pesquisadas nas 27 UFs e em órgãos federais. Há documentos ou consultas com placa e auto de infração comprovados em 25 UFs; PI e SE continuam lacunas. Isso mede a pesquisa, não o número de estados integrados.

Liste o catálogo offline ou inspecione páginas públicas para descobrir links:

```bash
node scripts/inspecionar-fontes-gratuitas.cjs --uf AM,PI,SE
node scripts/inspecionar-fontes-gratuitas.cjs --uf AL,PE,BR --verificar
```

O modo `--verificar` não envia placa ou Renavam, nem resolve CAPTCHA ou percorre os documentos encontrados. Veja o [guia de fontes gratuitas](docs/fontes-gratuitas.md) para conhecer evidências, limites e critérios de contribuição. A execução local usa recursos do próprio computador, sem exigir contratação de serviços.

## Licenças

MIT © [APIBrasil](http://jhowbhz.com).

O navegador Camoufox usa [MPL-2.0](https://github.com/daijro/camoufox/blob/main/LICENSE). Os pacotes Node.js [Camoufox](https://github.com/daijro/camoufox/blob/main/npm/LICENSE) e [Camoucore](https://github.com/CamouBrowser/camoucore/blob/main/typescript/LICENSE) usam MIT.
