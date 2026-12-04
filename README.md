# 💵 API de Multas Brasil 
A ideia desse repositório é centralizar e obter dados de Multas de todos os Detrans, através da técnica de Web Scraping e retornar os dados das multas em JSON

## Status do Scrap
Você pode acompanhar o status de cada scrap no link abaixo

<a href="https://status.apibrasil.com.br/status/whatsapp"> https://status.apibrasil.com.br </a>

## Consumindo com Javascript
```bash
yarn add api-multas
```

```ts
import ApiMultas from 'api-multas'

(async () => {

    const host = 'http://localhost:2222'; // seu localhost
    const token = '1234567890'; // você deve criar qualquer token

    const api = new ApiMultas();

    const request = await api.multas('mg', host, token, {
        placa: 'ABC1234',
        renavam: '00000000000',
        fonte: 'der'
    });

    console.log(request);

})();
```

## Alguns detalhes específicos por estado

### Minas Gerais

`POST /multas/mg` reúne dados dos portais públicos de trânsito e dos diários oficiais. O scraper roda localmente, e o header `token` usa o valor de `TOKEN` do seu próprio servidor. Envie a placa e, quando disponível, o Renavam como texto para preservar os zeros à esquerda. Este cURL pode ser importado no Postman.

```bash
curl --request POST 'http://localhost:2222/multas/mg' \
  --header 'Content-Type: application/json' \
  --header 'token: 1234567890' \
  --data-raw '{"placa":"ABC1D23","renavam":"00000000000"}'
```

O campo `data.debitosMultas.ocorrencia` reúne as infrações encontradas. Cada ocorrência tem `dataHoraMulta`, `dataVencimento`, `descricao`, `fonte`, `identificador`, `linhaDigitavel`, `local`, `uf` e `valor`. O retorno também inclui `dadosDoVeiculo`, `debitosDPVAT`, `debitosIPVA`, `debitosLicenciamento`, `outrosDebitos`, `pdf` e `restricoes`. O valor do auto pode continuar visível depois do pagamento. Os saldos e os campos que a fonte não informa ficam `null`.

- **DER-MG** pesquisa por placa e Renavam os autos do órgão 113200. A rota também busca editais públicos por placa quando a consulta de autos fica indisponível ou vazia. Apenas um auto identificado pode aparecer na lista de multas. [Consulta oficial](https://portal.der.mg.gov.br/obras-multas-frontend/#/consulta-autos) · [Editais desde junho de 2021](https://der.mg.gov.br/multas/editais-de-autuacao-penalidade-apos-15-de-junho-de-2021)
- **Detran-MG** tenta o extrato estadual com placa e Renavam. Quando o portal exige Gov.br, a rota reúne as ocorrências disponíveis nas demais fontes. [Serviço oficial](https://www.mg.gov.br/servico/consultar-situacao-do-veiculo)
- **Diário Oficial de MG** busca todas as páginas com as grafias da placa com e sem hífen. A janela padrão cobre dez anos. Envie `anoFabricacao` para limitar o início ao ano do veículo, ou `dataInicial` e `dataFinal` no formato `YYYY-MM-DD` para escolher o período. Só os autos associados no mesmo registro à placa e ao órgão 113100 entram nas ocorrências. Quando uma ficha de edital publica a placa e o chassi completo juntos, a rota preenche `dadosDoVeiculo.chassi`. Se as fichas lidas trouxerem chassis diferentes para o veículo, o campo fica `null`. [Acervo do Jornal Minas Gerais](https://www.mg.gov.br/servico/consultar-o-acervo-do-jornal-minas-gerais)
- **Diário Oficial de Uberlândia** combina a busca no portal municipal, disponível desde outubro de 2026, com as edições históricas distribuídas pelo projeto aberto Querido Diário. A consulta histórica usa as datas de publicação e extrai a linha que contém a placa e o AIT. A autuação e a penalidade do mesmo órgão e AIT entram uma única vez. O valor vem da publicação. A cobertura depende das edições disponíveis em cada acervo. [Diário municipal](https://diario.uberlandia.mg.gov.br/) · [Catálogo de Uberlândia](https://api.queridodiario.org.br/aggregates/MG?territory_id=3170206)
- **Diário Oficial dos Municípios Mineiros (AMM-MG)** pesquisa a placa com e sem hífen no mesmo período do Diário estadual. A busca abrange as prefeituras que publicam no acervo e depende do texto indexado pelo portal. Uma ocorrência entra no JSON quando o edital permite associar a placa ao número do auto. [Busca pública da AMM-MG](https://www.diariomunicipal.com.br/amm-mg/pesquisar)

Com apenas `{"placa":"ABC1D23"}`, a rota pesquisa os diários e os editais públicos do DER. `quantidade` conta as ocorrências recuperadas. Se o extrato estadual estiver indisponível e nenhuma fonte identificar um auto, a lista e a quantidade ficam `null`. Se o extrato estadual confirmar uma lista vazia e as outras fontes também não encontrarem autos, o retorno traz `[]` e quantidade `0`. O JSON consolidado contém `homolog` e `data`, inclusive se todas as consultas falharem (HTTP 502). Para consultar apenas uma fonte no formato original, envie `"fonte":"der"`, `"fonte":"detran"` ou `"fonte":"diario"`.

Quando o DER-MG confirma a grafia antiga da placa para o mesmo Renavam, a consulta conjunta também pesquisa essa grafia nos diários. Os campos de saldo de multas, IPVA, licenciamento e DPVAT ficam `null` porque as fontes integradas não informam o saldo devedor do veículo. O valor publicado de cada auto aparece em `debitosMultas.ocorrencia[].valor`.

Com o Renavam, a rota usa os AITs encontrados nos editais de Uberlândia para consultar a situação de cada um na Settran. O retorno padrão exclui os que a Prefeitura marcou como pagos. Envie `"incluirPagas": true` para incluir esses autos. Quando o órgão só publica o edital, a ocorrência aparece com o valor disponível e a situação de pagamento continua desconhecida. [Serviço municipal de multas](https://www.uberlandia.mg.gov.br/prefeitura/secretarias/transito-e-transportes/multas-de-transito-2/)

O índice histórico de Uberlândia requer Python 3.10 ou superior com a biblioteca padrão. A primeira consulta baixa os arquivos públicos dos anos solicitados e monta um banco SQLite. As seguintes reutilizam esse banco. A atualização consulta o catálogo pelo código do município, e a busca da placa ocorre no servidor local. Para escolher o interpretador ou o caminho do banco, configure `MG_ACERVO_PYTHON` ou `MG_UBERLANDIA_ACERVO_DB`. Por padrão, o banco fica em `api-multas/uberlandia.sqlite3` no diretório de cache do usuário.

Na janela padrão de dez anos testada em dezembro de 2026, o banco ocupou cerca de 514 MiB. O complemento lê as edições individuais disponíveis após o último arquivo anual. Há lacunas entre essas edições e o início do portal municipal atual.

Observações para o estado de PI, PA que por ter captcha é necessário obter uma chave do <a href="2captcha.com" target="_blank" > 2captcha </a>

```ts
import ApiMultas from 'api-multas'

(async () => {

    const host = 'http://localhost:2222';
    const token = '1234567890';

    const api = new ApiMultas();

    //use o webhook.site para visualizar o retorno
    const request = await api.multas('pi', host, token, {
        placa: "ABC1234",
        renavam: "0000000000",
        twocaptchaapikey: "abc1234abc1234abc1234abc1234",
        webhook: "https://webhook.site/3545dc20-14ff-4c74-bee0-755762fd834a"
    });

    console.log(request);

})();
```

Link do pacote
<a href="https://www.npmjs.com/package/api-multas" target="_blank"> https://www.npmjs.com/package/api-multas </a>

## Estados suportados
Ainda não suportamos todos os estados, em breve  iremos adicionar mais estados, se quiser sugerir um estado, abra uma PR

|    DETRAN    |   SITUAÇÃO        |   DISPONIBILIDADE    |    OBSERVAÇÕES                         |
|---------------|-------------------|----------------------|----------------------------------------
| Minas Gerais | Por fonte | Diário Oficial e autos do DER-MG | Extrato estadual do Detran-MG com login Gov.br |
|    Detran AL	|	DISPONÍVEL      |    Operacional       |                                       |
|    Detran PB	|	DISPONÍVEL      |    Operacional       |                                       |
|    Detran GO	|	DISPONÍVEL      |    Operacional       |                                       |
|    Detran MA	|   DISPONÍVEL      |    Operacional       |                                       |
|    Detran DF	|   DISPONÍVEL      |    Operacional       |                                       |
|    Detran MS	|	DISPONÍVEL      |    Operacional       |                                       |
|    Detran PE	|   DISPONÍVEL      |    Operacional       |                                       |
|    Detran SE	|   DISPONÍVEL      |    Operacional       |                                       |
|    Detran PR	|   DISPONÍVEL      |    Operacional       |                                       |
|    Detran PI	|   DISPONÍVEL      |    Operacional       | Necessário informar 2Captcha/Webhook  |
|    Detran PA	|   DISPONÍVEL      |    Operacional       | Necessário informar 2Captcha/Webhook  |
|    Detran SC	|   DISPONÍVEL      |    Operacional       | Necessário informar 2Captcha          |
|    Detran AC	|Em desenvolvimento |                      |                                       |
|    Detran AM	|Em desenvolvimento |                      |                                       |
|    Detran BA	|Em desenvolvimento |                      |                                       |
|    Detran CE	|Em desenvolvimento |                      |                                       |
|    Detran ES	|Em desenvolvimento |                      |                                       |
|    Detran MT	|Em desenvolvimento |                      |                                       |
|    Detran RJ	|Em desenvolvimento |                      |                                       |
|    Detran RN	|Em desenvolvimento |                      |                                       |
|    Detran RO	|Em desenvolvimento |                      |                                       |
|    Detran RR	|Em desenvolvimento |                      |                                       |
|    Detran RS	|Em desenvolvimento |                      |                                       |
|    Detran SP	|Em desenvolvimento |                      |                                       |
|    Detran TO  |Em desenvolvimento |                      |                                       |

## Dependencias (Linux)
```bash
apt update -y && apt upgrade -y && apt install git curl -y 
```

## Instalando Node 18 (Linux)
```bash
curl https://raw.githubusercontent.com/creationix/nvm/master/install.sh | bash  && source ~/.profile  && nvm install 18 && nvm use 18
```

## Instalando Yarn (Linux)
```bash
curl -sS https://dl.yarnpkg.com/debian/pubkey.gpg | sudo apt-key add - && echo "deb https://dl.yarnpkg.com/debian/ stable main" | sudo tee /etc/apt/sources.list.d/yarn.list && sudo apt update -y && sudo apt install yarn -y && yarn global add pm2
```

## Instalando Node e Yarn (Windows)
Você irá precisar do Node 18+ para utilizar essa API

#### Dowload Yarn
https://classic.yarnpkg.com/lang/en/docs/install/#windows-stable

#### Download Node
https://nodejs.org/pt-br/download

## Instalação API (Linux)
```bash 
cd /opt/
```

```bash
git clone https://github.com/APIBrasil/api-multas.git && cd /api-multas
```

```bash
cp .env-exemplo .env && yarn && yarn start
```

## Rodando em Background
```bash
yarn add pm2 --global
```

```bash
pm2 start dist/index.js --name=API-MULTAS
```

## Exemplos de requests e respostas
```
[POST] https://localhost:2222/multas/mg
```
```
[POST] https://localhost:2222/multas/al
```
## Payloads de request padrão 
O payload pode variar de acordo com o estado.
```json
{ 
    "placa":"ABC1234",
    "renavam":"00000000000"
}
```

## Response da request padrão
O response pode variar de acordo com o estado.
```json
{
    "placa": "ABC1234",
    "renavam": "00000000000",
    "multas": [
        {
            "sequencia": "1",
            "processo": "00000000",
            "descricao": "TRANSITAR EM VELOCIDADE SUPERIOR A MAXIMA PERMITIDA EM ATE 2",
            "local": "AV. RISOLETA NEVES  A 138M DA RUA RAIMUNDA FERREIR",
            "valor": 152.11
        },
        {
            "sequencia": "2",
            "processo": "00000000",
            "descricao": "DIRIGIR VEICULO SEGURANDO TELEFONE CELULAR",
            "local": "AVE AFONSO SILVA ESQUINA RUA ESPIRITO DE LUZ",
            "valor": 299.54
        }
    ]
}
```

## Observações importantes
⚠️ Essa API é apenas parte de um estudo pessoal, use em produção por sua conta e risco, lembre-se essa API se basea em técnicas de web scrap para obter os dados em transformar em JSON, se o DETRAN do seu estado alterar algo nos avise para que possamos corrgir. 

## License

MIT © [APIBrasil](http://jhowbhz.com)
