# Por que a consulta do Paraná retorna acesso negado?

Verificação em **07/12/2026**. O endpoint legado do Detran-PR respondeu HTTP 401 com `Permissao negada`. O controller antigo não realizava login: capturava a falha e devolvia HTTP 200 com uma mensagem de erro. A correção distingue falha da origem, entrada inválida e autenticação local. **Ela não restabelece o acesso ao extrato estadual.**

## Consultar a rota e interpretar o retorno

Use `POST /multas/pr` com o header `token` igual ao `TOKEN` do `.env`. A rota agora exige essa autenticação local. Envie `renavam` como texto de 9 a 11 dígitos; espaços externos são removidos e zeros à esquerda completam 11 posições. Não é necessário enviar placa.

O exemplo usa um identificador ilustrativo; substitua pelo Renavam do veículo:

```http
POST http://localhost:2222/multas/pr
Content-Type: application/json
token: seu_token_da_api

{"renavam":"00123456789"}
```

O token protege esta API e não autoriza acesso ao Detran. Quando a origem nega permissão, a resposta é HTTP 502 com `code: "PR_UPSTREAM_AUTH_REQUIRED"` e `service_url` para o serviço oficial. A aplicação não retorna uma lista vazia nem considera a consulta concluída.

| HTTP | Diagnóstico | Ação |
| --- | --- | --- |
| 401 | Token local ausente ou inválido | Confira o header `token` e o `TOKEN` da API. |
| 400 | `PR_INVALID_INPUT` | Envie Renavam como texto de 9 a 11 dígitos. |
| 500 | `PR_CONFIG_ERROR` | Confira `PR_URL` no `.env` conforme `.env-exemplo`. |
| 502 | `PR_UPSTREAM_AUTH_REQUIRED` | O Detran recusou acesso; utilize o serviço oficial autenticado. |
| 504 | `PR_TIMEOUT` | A origem não concluiu a resposta dentro do prazo. |
| 502 | Outros erros `PR_*` | A resposta externa não pôde ser utilizada; não interprete como ausência de multas. |

As requisições têm prazo total de 15 segundos, limite de resposta de 2 MiB e não seguem redirecionamentos. O token e os cookies recebidos pela API não são enviados ao Detran. `PR_URL` aceita o endpoint oficial HTTPS ou servidor HTTP em loopback para testes, sem credenciais embutidas.

Respostas JSON legadas compatíveis continuam sendo repassadas. Esse comportamento foi testado com respostas simuladas; não houve consulta estadual positiva real nesta verificação. A rota PR não participa do replay de 24 horas de `/multas` e `/multas/nacional`.

## O que o portal oficial permite

O [extrato completo](https://www.detran.pr.gov.br/servicos/Transporte-e-Transito/Veiculos/Consultar-extrato-de-veiculo-0A30boka) exige identificação. O fluxo atual de consulta do [GIT Cidadão](https://gitcidadao.paas.pr.gov.br/) também encaminha à Central de Segurança.

O [extrato público](https://www.extratodebito.detran.pr.gov.br/detranextratos/geraExtrato.do?action=iniciarProcesso) pede Renavam e CAPTCHA. Conforme a [mudança oficial de 2023](https://www.detran.pr.gov.br/Noticia/Detran-PR-realiza-mudancas-na-consulta-de-extrato-de-veiculos), ele informa somente a existência de débitos. Valores e detalhes ficam no acesso autenticado. Alterar headers CORS ou a versão declarada do aplicativo não fornece essa autorização.

## Alternativa gratuita para publicações históricas

A [busca de editais publicada no DER-PR](https://www.der.pr.gov.br/webservices/der/notificacoes) respondeu sem login ou CAPTCHA. Uma consulta com placa retornou ausência explícita de ocorrências publicadas. Um PDF do catálogo, publicado em 03/12/2026, tem 43 páginas e campos placa, auto, data e código de infração. O documento identifica Detran/PR; a hospedagem no DER não determina o órgão autuador.

Essa fonte ainda não está integrada. O formato positivo da busca por placa não foi validado. O HTML mantém o catálogo inteiro mesmo quando a pesquisa não encontra ocorrências; seus links não podem ser tratados como resultados da placa. Editais não informam necessariamente pagamento, cancelamento ou saldo atual e não substituem o extrato estadual.
