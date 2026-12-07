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
| AM | Amazonas | ✅ Comprovado | IMMU Manaus: duas consultas retornaram 5 e 7 autos municipais. Saldo atual desconhecido. |
| CE | Ceará | ✅ Comprovado | Detran-CE: consulta real retornou 10 autos com identidade conferida. |
| GO | Goiás | ✅ Comprovado | Goinfra: um auto histórico confirmado em PDF e ausência de edital em outra amostra. Sem saldo atual. |
| BA | Bahia | 🟡 Limitado | SIT-BA: cinco negativos com veículo identificado. Resultados com autos ainda não são interpretados. |
| ES | Espírito Santo | 🟡 Limitado | DER-ES: negativos reais; formato positivo testado apenas com resposta simulada. |
| MG | Minas Gerais | 🟡 Por fonte | DER e Diário responderam sem ocorrências nos recortes testados. Extrato estadual exige Gov.br. |
| SP | São Paulo | 🟡 Histórico | Santos integrado para publicações de 2020 a 14/08/2023; consulta positiva real ainda não comprovada. |
| AC | Acre | ⚪ Não comprovado | Editais de Rio Branco pesquisados; integração pendente. |
| AL | Alagoas | ⚪ Não comprovado | Coletor legado não validado; editais públicos catalogados. |
| AP | Amapá | ⚪ Não comprovado | Documentos públicos pesquisados; integração pendente. |
| DF | Distrito Federal | ⚪ Não comprovado | Sem coletor validado; decisões DER/JARI pesquisadas. |
| MA | Maranhão | ⚪ Não comprovado | Coletor legado falhou; editais públicos catalogados. |
| MS | Mato Grosso do Sul | ⚪ Não comprovado | Coletor legado não validado; documentos públicos pesquisados. |
| MT | Mato Grosso | ⚪ Não comprovado | Sem coletor validado; decisões da Sinfra pesquisadas. |
| PA | Pará | ⚪ Não comprovado | Coletor legado depende de serviço pago e não foi validado. |
| PB | Paraíba | ⚪ Não comprovado | Consulta bloqueada por verificação; editais municipais catalogados. |
| PE | Pernambuco | ⚪ Não comprovado | Positivos encontrados em PDFs do DER; fonte ainda não integrada à rota. |
| PI | Piauí | ⚪ Não comprovado | Legado não validado; alternativa automática por placa ainda não comprovada. |
| PR | Paraná | ⚪ Não comprovado | Endpoint legado nega acesso; extrato completo exige identificação. [Diagnóstico e alternativas](docs/detran-pr.md). |
| RJ | Rio de Janeiro | ⚪ Não comprovado | Editais do Rio pesquisados; integração pendente. |
| RN | Rio Grande do Norte | ⚪ Não comprovado | Editais de Caicó pesquisados; integração pendente. |
| RO | Rondônia | ⚪ Não comprovado | Editais de Porto Velho pesquisados; integração pendente. |
| RR | Roraima | ⚪ Não comprovado | Coletor legado não extrai multas; documentos públicos pesquisados. |
| RS | Rio Grande do Sul | ⚪ Não comprovado | Acervo público de editais confirmado; integração pendente. |
| SC | Santa Catarina | ⚪ Não comprovado | Legado não validado; editais e formulário alternativo pesquisados. |
| SE | Sergipe | ⚪ Não comprovado | Coletor legado falhou; alternativa automática por placa ainda não comprovada. |
| TO | Tocantins | ⚪ Não comprovado | Coletor legado não extrai multas; documentos públicos pesquisados. |

A [auditoria das 27 UFs](docs/cobertura-nacional.md) detalha as consultas, os bloqueios e as evidências. Rotas legadas podem retornar erros dentro de HTTP 200; o código HTTP sozinho não comprova sucesso.

## Rodar localmente

Use **Node.js 24 LTS** e npm. Dentro de uma cópia do repositório, crie o `.env` apenas se ele ainda não existir.

No PowerShell:

```powershell
if (!(Test-Path .env)) { Copy-Item .env-exemplo .env }
npm install
npm run browser:install
```

No Linux ou macOS:

```bash
[ -f .env ] || cp .env-exemplo .env
npm install
npm run browser:install
```

Defina `TOKEN` com um segredo local e escolha `PORT` no `.env`. Para usar os exemplos abaixo, configure `PORT=2222`. Sem essa variável, o servidor usa a porta 3000. O token protege sua API; não é uma credencial de serviço externo.

Inicie o servidor:

```bash
npm start
```

O comando compila TypeScript e inicia a API. `npm run dev` recompila ao editar os arquivos. O Camoufox fica no cache do usuário; execute a API com o mesmo usuário ou configure `CAMOUFOX_EXECUTABLE_PATH`.

## Consultar multas

Use `POST /multas/nacional` com o header `token` igual ao `TOKEN` configurado. Envie placa e Renavam como texto para preservar os zeros à esquerda. Substitua os dados ilustrativos pelo veículo que deseja consultar:

```http
POST http://localhost:2222/multas/nacional
Content-Type: application/json
token: seu_token_da_api

{
  "placa": "ABC1D23",
  "renavam": "00000000000"
}
```

A rota reúne as fontes públicas existentes e os coletores IMMU Manaus, Goinfra, DER-ES e SIT-BA. Ela não abre o extrato estadual do Detran-MG, que exige Gov.br, nem aciona os serviços pagos dos handlers legados.

Para restringir publicações de editais, envie `dataInicial` e `dataFinal` no formato `YYYY-MM-DD`. Sem datas, a janela padrão cobre dez anos; `anoFabricacao` pode limitar o início. Esses filtros são de publicação, não de vencimento ou pagamento.

A resposta contém `homolog`, `data` e `consulta`. Os campos principais são:

| Campo | Conteúdo |
| --- | --- |
| `data.debitosMultas.ocorrencia` | Autos recuperados, com fonte, identificador e campos conhecidos |
| `data.pdf` | URL do relatório PDF |
| `consulta.status` | `parcial` ou `inconclusiva` |
| `consulta.resultadosPorFonte` | Resultados e limites das fontes que fornecem esse resumo |
| `consulta.fontesIndisponiveis` | Códigos das fontes que falharam |
| `consulta.coberturaNacionalCompleta` | `false`, pois a cobertura integral não está comprovada |

`valor` conserva o valor informado pela fonte; `valorAPagar` só é preenchido quando há saldo confirmado. Campos desconhecidos ficam `null`. Editais históricos não provam dívida atual, e uma busca vazia não significa ausência nacional de multas. Sem dados suficientes, a consulta retorna HTTP 502 e o diagnóstico `CONSULTA_INCONCLUSIVA`.

`POST /multas` mantém a consulta pública anterior. As rotas `/multas/<uf>` são legadas e têm contratos e requisitos próprios; a existência da rota não representa o status da tabela acima.

## Replay por 24 horas

`POST /multas` e `POST /multas/nacional` guardam respostas HTTP 200 completas em caches separados. Repetir a mesma consulta durante 24 horas devolve o mesmo JSON e PDF, sem nova coleta. O prazo começa no início da coleta original e não é renovado pelos acessos.

A chave considera placa e Renavam normalizados, período, `anoFabricacao` quando usado no período padrão e `incluirPagas`. Autenticação e validação continuam obrigatórias. Erros não ficam no cache; PDF removido ou vencido exige nova consulta.

O header `X-Consulta-Cache` indica:

| Valor | Significado |
| --- | --- |
| `MISS` | Consulta nova concluída e salva |
| `HIT` | Replay do resultado armazenado |
| `COALESCED` | Chamada compartilhou uma coleta em andamento |
| `BYPASS` | Resposta não armazenada |

`X-Consulta-Cache-Criado-Em` e `X-Consulta-Cache-Expira-Em` informam a validade. Preserve `CONSULTA_CACHE_DIR` e `PDF_STORAGE_DIR` para manter o replay após reiniciar. Os diretórios padrão ficam em `.cache/`.

O replay idêntico não está garantido entre múltiplos processos que compartilham o mesmo diretório de cache. A [auditoria de concorrência](docs/analise-consulta-nacional.md#auditoria-da-implementação-e-do-replay) registra as limitações e correções pendentes.

## Testar consultas simultâneas

O script inclui [100 veículos de referência](scripts/dados/veiculos-multas.json) e lê `TOKEN` e `PORT` do `.env`. Com a API rodando, confira o lote sem enviar requisições e depois execute com três consultas simultâneas:

```bash
npm run consultar:multas -- --nacional --simular
npm run consultar:multas -- --nacional --concorrencia 3 --salvar-respostas
```

Use `--uf AM,CE`, `--placa NOZ8474`, `--limite 5` ou `--help` para filtrar e conferir as opções. Os relatórios ficam em `resultados/`. As contagens de referência são históricas, com datas sem ano; não comprovam os débitos atuais.

Para executar os testes automatizados:

```bash
npm test
```

A suíte compila o projeto e executa dois arquivos por vez para limitar o uso de navegadores. Consultas reais externas são verificadas separadamente.

## Fontes gratuitas e contribuição

O [catálogo de 59 entradas](scripts/dados/fontes-gratuitas.json) reúne alternativas pesquisadas nas 27 UFs e em órgãos federais. Há documentos ou consultas com placa e auto de infração comprovados em 25 UFs; PI e SE continuam lacunas. Isso mede a pesquisa, não o número de estados integrados.

Liste o catálogo offline ou inspecione páginas públicas para descobrir links:

```bash
node scripts/inspecionar-fontes-gratuitas.cjs --uf AM,PI,SE
node scripts/inspecionar-fontes-gratuitas.cjs --uf AL,PE,BR --verificar
```

O modo `--verificar` não envia placa ou Renavam, nem resolve CAPTCHA ou percorre os documentos encontrados. Veja o [guia de fontes gratuitas](docs/fontes-gratuitas.md) para conhecer evidências, limites e critérios de contribuição. A execução local usa recursos do próprio computador, sem exigir contratação de serviços.

## Licenças

MIT © [APIBrasil](http://jhowbhz.com).

O navegador Camoufox usa [MPL-2.0](https://github.com/daijro/camoufox/blob/main/LICENSE). Os pacotes Node.js [Camoufox](https://github.com/daijro/camoufox/blob/main/npm/LICENSE) e [Camoucore](https://github.com/CamouBrowser/camoucore/blob/main/typescript/LICENSE) usam MIT.
