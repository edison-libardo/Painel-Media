# Gestão Média e Telemetria

Painel web para consolidar indicadores de consumo de combustível e telemetria de frotas. Para uso em produção, acesse o site publicado no Netlify. Os dados operacionais e históricos são sincronizados pelo Firebase; os arquivos importados são processados no navegador. Para desenvolvimento local, use um servidor HTTP conforme descrito abaixo.

O painel não baixa backups automaticamente; use o botão **Backup** para baixar uma cópia JSON quando desejar, ou **Restaurar** para carregar uma cópia existente. O backup contém os dados processados do painel, não uma cópia dos arquivos de origem.

## Funcionalidades

- A tabela **Detalhes Motorista** mantem o cabecalho visivel enquanto a pagina e rolada.
- Importação de CSV, Excel (`.xlsx`/`.xls`) e relatórios PDF da Truckpag.
- Cruzamento de consumo e telemetria por motorista, matrícula/CPF ou placa.
- Alertas de telemetria detectam notas críticas iguais ou inferiores a 60/100 (ou 6/10 quando a planilha usa escala de 0 a 10) e informam quantos condutores estão nessa faixa.
- A página de rankings apresenta quantidade e percentual de motoristas por faixa de nota: 90–100, 80–89, 70–79, 60–69 e 00–59. As faixas não se sobrepõem, as notas 0–10 são convertidas para 0–100 e o percentual considera motoristas únicos com nota válida.
- Indicadores, rankings de desempenho e amostragem operacional detalhada.
- Na página **Comparativo**, a aba **Detalhes Motorista** compara, pelo nome do motorista, KM rodado, litragem, média real, valor total e economia gerada entre os dois históricos selecionados.
- A aba **Gráficos** do comparativo exibe KPIs e gráficos interativos de eficiência, custo e escala operacional para os períodos selecionados.
- Na aba **Gráficos**, alterne entre os dois períodos comparados e todos os históricos salvos; os tooltips da visão mensal informam a variação em relação ao mês anterior.
- KPIs de KM total, média real total (KM total dividido pela litragem dos registros válidos), litragem total, valor total da coluna de abastecimento e custo médio ponderado por KM rodado.
- Os KPIs de KM rodado total e litragem total incluem todos os motoristas; NILSON ROGERIO RIBEIRO, RAFAEL MARCOS DE SOUZA e LETICIA DA SILVA não são mais excluídos desses totais.
- Busca por motorista/placa e demais filtros atualizam os KPIs conforme os registros filtrados; as colunas das tabelas podem ser ordenadas por valor numérico ou alfabeticamente ao clicar no cabeçalho, além de paginação, exportação CSV e impressão.
- A paginação permite exibir 5, 10, 20 ou 50 registros por página; o seletor não exibe seta decorativa.
- Clique no cabeçalho **Economia (R$)** para alternar maior→menor e menor→maior; valores negativos são ordenados pelo sinal e magnitude monetária.
- Edição direta de placa, tipo de veículo, média real, KM rodado, nota de telemetria e prêmio obtido; alterações são salvas no navegador e recalculam os indicadores.
- O cadastro central de placas em `js/services/plate-registry.js` é consultado nas inclusões, edições, importações e restaurações do painel principal. Na análise CNPJ de volume, placas não cadastradas nos CSVs são mantidas para não alterar os totais e exibidas em um aviso; placas são agrupadas sem diferenciar caixa, espaços e hífens.
- Na tabela de amostragem, a célula **Média Real** recebe fundo verde fraco quando é igual ou superior à **Média Fábrica**, e vermelho fraco quando é inferior.
- Nas colunas **Economia (L)** e **Economia (R$)**, valores negativos recebem fundo vermelho fraco e positivos recebem fundo verde fraco; valores zero ou ausentes ficam sem destaque.
- As tabelas Top 10 de telemetria não exibem as colunas **Fx verde** e **Embalo**.
- O indicador de frota conta placas únicas com tipo de veículo informado; placas repetidas são contabilizadas uma única vez.
- Na tabela de amostragem, registros de um mesmo motorista são agrupados automaticamente em uma linha total; use **+** para expandir e consultar os dados de cada placa. Litros, valores, KM, economias e prêmios são somados; médias de consumo são recalculadas pelos totais de KM/litros e os indicadores de telemetria são apresentados como médias das placas. O agrupamento afeta apenas a exibição: os registros importados permanecem separados para edição e filtragem.
- RAFAEL MARCOS DE SOUZA é excluído dos rankings e dos indicadores e classificações do comparativo; seus registros permanecem disponíveis na amostragem e nos históricos.
- Ação de reset para apagar os dados importados do painel.
- Salvamento automático no navegador, sem downloads de backup após alterações; há opção para baixar um backup JSON manualmente ou restaurar um arquivo existente.
- A página **Histórico** permite salvar snapshots mensais locais, renomeá-los, visualizá-los e editar todas as colunas de um snapshot. No modo de edição, também é possível excluir linhas com confirmação; os indicadores são recalculados e as alterações são salvas no próprio histórico sem modificar os dados atuais do painel.
- A página **Comparativo** compara dois históricos salvos com cartões de KPI por métrica, mostrando o período de referência, o anterior e a variação absoluta; inclui rankings Top 10 responsivos vinculados aos mesmos motoristas do período anterior e distribuição das cinco faixas de notas de telemetria com barras proporcionais.
- A página **Frota** acompanha a disponibilidade dos 91 veículos, mostra quantidades e percentuais, permite registrar início de ocorrência, motivo e previsão de liberação (ou marcar **Sem Previsão**). A sincronização do estado vivo é reiniciada a cada edição e ocorre após 10 segundos sem novas alterações; somente administradores podem alterar esse estado. As abas diárias têm rascunhos independentes do estado vivo, permitem adicionar, editar e remover linhas e gravam somente pelo botão **Salvar**; administradores e consultores podem editar e salvar. Um dia sem captura começa como cópia do estado vivo confirmado, e dias futuros não podem ser alterados. Gravações concorrentes são recusadas com aviso para recarregar o dia, em vez de sobrescrever a edição de outra pessoa.
- O cartão **Média Mensal** calcula a média de veículos disponíveis (e seu percentual da frota) usando somente as capturas existentes do primeiro dia do mês até o dia selecionado; informa a cobertura e não trata dias sem captura como zero. Na aba **Atual**, o período termina hoje.
- O menu **Torre**, ao lado de **Consumo e telemetria**, reúne as páginas **Resumo por CNPJ**, **Volume e preço por litro**, **Notas Fiscais**, **Frota** e **Gerador de mensagem**. Elas mantêm o cabeçalho e o acesso autenticado do Libardo, com conteúdo integrado visualmente à página principal.
- **Notas Fiscais** aceita vários PDFs, extrai e soma o campo **Valor Total da Nota** e compara o resultado com a soma dos boletos informados. Para cada boleto, sugere as notas que totalizam o valor; combinações ambíguas exigem seleção manual e notas direcionadas a mais de um boleto são sinalizadas. O processamento ocorre no navegador; confira os valores extraídos. PDFs sem texto selecionável podem ser corrigidos manualmente no próprio painel.
- Um seletor deslizante com ícones de sol e lua alterna entre os temas claro e escuro em todas as telas; a preferência é compartilhada com os painéis da Torre e persiste no navegador.

- Ao ordenar **Média Real**, motoristas agrupados são posicionados pela média total exibida na linha consolidada; os detalhes das placas não alteram a posição do grupo.

## Estrutura

```text
gestao-media-telemetria/
├── assets/
│   ├── images/
│   └── icons/
├── css/
│   ├── variables.css
│   ├── global.css
│   ├── tailwind.css
│   └── dashboard.css
├── js/
│   ├── components/
│   │   ├── operational-table.js
│   │   └── rankings.js
│   ├── services/
│   │   ├── data-service.js
│   │   ├── history-service.js
│   │   └── shared-storage.js
│   ├── file-protocol-guard.js
│   ├── dashboard.js
│   ├── history.js
│   └── comparison.js
├── public/
│   └── _redirects
├── public/torre/Painel_CNPJ/
│   └── arquivos estáticos originais do painel CNPJ
├── torre/Painel_Romano/
│   ├── src/
│   └── configuração, dependências e testes da aplicação
├── scripts/
│   ├── open_panel.ps1
│   └── truckpag_pdf.py
├── tests/
│   └── test_truckpag_pdf.py
├── data/
├── index.html
├── rankings.html
├── historico.html
├── comparativo.html
├── torre-cnpj.html
├── torre-cnpj-volume.html
├── torre-romano.html
├── requirements.txt
├── postcss.config.cjs
├── tailwind.config.cjs
├── vite.config.js
├── .gitignore
└── README.md
```

## Executar localmente

Requer Node.js 20 ou superior. A partir desta pasta, instale as dependências e inicie o servidor de desenvolvimento:

```powershell
npm install
npm run dev
```

Para validar a publicação de produção, execute `npm run build`. O comando gera o HTML único do Painel Romano em sua pasta de build e o copia para `public/torre/Painel_Romano/` antes de gerar o painel principal em `dist/`; o Vite publica então as aplicações da Torre em `dist/torre/`. Os arquivos do CNPJ são publicados diretamente de `public/torre/Painel_CNPJ/`. O `npm install` executado na raiz instala as dependências necessárias para ambos os painéis, sem depender de `node_modules` pré-existentes nas pastas copiadas nem de builds prévios. O Netlify usa esse build por meio de `netlify.toml`. Tailwind CSS e os gráficos são compilados localmente. Fontes, PDF.js e a biblioteca de leitura Excel continuam sendo carregados sob demanda ou de CDNs. Os arquivos importados permanecem no navegador utilizado.

## GitHub Pages (prévia estática)

O workflow de GitHub Actions publica uma prévia estática em `https://edison-libardo.github.io/Painel-Media/` quando há push para `main` ou ao executá-lo manualmente em **Actions**. Para habilitar a publicação, abra **Settings → Pages** no repositório e selecione **GitHub Actions** em **Build and deployment → Source**. O workflow instala as dependências com Node.js 20, compila a aplicação desta pasta com o caminho-base `/Painel-Media/` e publica `dist/`. Para autenticar na prévia, adicione `edison-libardo.github.io` aos domínios autorizados em **Firebase Authentication → Settings → Authorized domains**.

GitHub Pages serve apenas arquivos estáticos e não executa funções Netlify; portanto, recursos que dependam dessas funções não estarão disponíveis nessa prévia. O Netlify continua sendo o ambiente de produção e mantém as interações do backend. A configuração padrão do Netlify não é alterada.

As páginas Torre incluem `torre-cnpj.html`, `torre-cnpj-volume.html`, `torre-notas-fiscais.html`, `torre-frota.html` e `torre-romano.html`. As telas CNPJ e o Gerador de Mensagem são apresentados sem moldura de iframe, com altura ajustada automaticamente; o Gerador mantém seu fundo romano original. Os estilos e o estado local das aplicações permanecem isolados do layout Libardo. O bootstrap exige usuário autenticado antes de carregar cada iframe; o acesso direto às páginas publicadas redireciona ao wrapper correspondente. As telas Torre não inicializam os dados compartilhados do painel Consumo e telemetria.

## Importação

Na tela de amostragem, use **Import** para selecionar o relatório de consumo e, se disponível, a planilha de telemetria. O relatório Truckpag deve conter texto selecionável; PDFs digitalizados como imagem precisam de OCR antes da importação. O botão **Reset** limpa os dados salvos localmente e restaura os indicadores e tabelas.

Na página **Torre → Notas Fiscais**, selecione ou arraste vários arquivos PDF e informe um ou mais valores de boleto. O sistema sugere quais notas formam cada total, mas pede confirmação quando há mais de uma combinação possível e avisa quando uma nota foi atribuída a mais de um boleto. Os totais só são comparados quando cada nota e boleto tem um valor válido; valores de notas não localizados ou ambíguos podem ser conferidos e informados manualmente.

Registros das placas `SFI4F04`, `SXV3D91`, `FZJ3C73`, `RAH0I63`, `QJW8426`, `TPN2E04` e `EMP0000` são excluídos da importação Truckpag e da consolidação, mesmo que existam dados correspondentes na telemetria.

Na planilha de premiação/telemetria, motoristas cujo nome contenha `PX` como palavra isolada não recebem valor em **Prêmio obtido**; o campo fica em branco no painel.

Na importação de telemetria, linhas repetidas do mesmo motorista são consolidadas em um único registro. Valores preenchidos, como nota e prêmio obtido, são mantidos mesmo quando outra linha do motorista está vazia, evitando duplicar os dados no painel.

O indicador **Premiação Acumulada** considera os valores brutos da coluna **Valor Prêmio** da planilha, inclusive os de nomes com `PX`; esses valores permanecem ocultos na coluna individual **Valor Prêmio Obtido** para respeitar a regra de exibição.

Critério informado para elegibilidade à bonificação de telemetria: nota igual ou superior a 70 e mais de 1.000 km rodados. Metas de KM por tipo de veículo: Carreta 12.000 km, Bitruck 12.000 km, Truck 8.000 km e Acello 2.000 km.

O cruzamento remove o marcador final `PX` do nome e aceita uma diferença de um caractere somente quando há um único nome candidato. Quando um relatório PDF Truckpag está importado, o KM do PDF prevalece sobre o KM da planilha de premiação; registros sem correspondência no PDF ficam sem KM, e edições de KM são gravadas somente no registro Truckpag. Sem PDF importado, mantém-se o comportamento anterior. Registros de consumo em placas distintas continuam separados, mesmo quando pertencem ao mesmo motorista.

O campo **Tipo Veículo** é lido de **tipo conjunto** na planilha de premiação e exibe somente `ACELLO`, `TRUCK`, `BITRUCK` ou `CARRETA`; valores fora dessas categorias ficam em branco.

### Parser Python para relatórios Truckpag

O parser usa as tabelas do PDF (`pdfplumber`) para localizar cabeçalhos e associar cada linha de placa ao motorista, inclusive quando o bloco do motorista começa em uma página anterior. Para preparar o JSON aceito pelo painel:

```powershell
py -m pip install -r requirements.txt
py scripts\truckpag_pdf.py C:\caminho\relatorio_media.pdf -o data\truckpag.json
```

No painel, importe `data\truckpag.json` como arquivo de **Consumo e Vinculação**. O PDF também pode ser importado diretamente pelo navegador. Para executar os testes do parser:

```powershell
py -m unittest discover -s tests -t .
```

## Firebase and Netlify deployment

The web app uses Firebase Authentication (email/password) and Cloud Firestore. The Firebase web configuration lives in `js/firebase-config.js`; its API key is intended for browser use and is not an administrative credential.

1. Enable Email/Password in Firebase Authentication and create a Firestore database in production mode. Publish `firestore.rules` before inviting users and whenever access rules change. The Netlify and GitHub Pages builds do not publish Firestore rules. For Frota, `fleetAvailability/current` remains the live state at schema version 1 and retains its existing schema/autosave; only `adm` can write it. `fleetAvailabilitySnapshots/{YYYY-MM-DD}` stores a separate complete daily copy with `schemaVersion`, `date`, `capturedAt`, `capturedBy`, `vehicles`, `updatedBy` and `updatedAt`. A new snapshot preserves its original author/date on subsequent edits; every edit records the last operator UID and server update time. Older snapshots without `updatedBy` remain readable and gain the field on their next edit. Both `adm` and `consultor` can create/edit snapshots; deletion remains denied. The app and Firestore Rules reject future dates, and the transaction compares the previously read `updatedAt` so concurrent changes produce a conflict instead of a last-write-wins overwrite. Rules validate role, document/date identity, immutable creation metadata on updates, server timestamps, authenticated operator UID and the 91-vehicle limit. Existing live fleet records remain compatible: missing `occurrenceStartDate` and `noReleaseDate` values are read as an empty date and `false`. Review and deploy the updated `firestore.rules` separately; builds do not deploy rules. The plate whitelist is checked in application writes; Firestore Rules cannot inspect each nested plate in arrays, so authorized direct Firestore writes can bypass this check. Strict server-side enforcement would require routing these writes through a trusted validator.
2. Create the first user in Firebase Authentication. In Firestore, create `users/{uid}` with `email` and `role: "adm"` so that this first account can access the panel.
3. Create a dedicated Google Cloud service account for the Netlify function. Grant only Firebase Authentication Admin and Cloud Datastore User permissions. Store its JSON key as the Netlify environment variable `FIREBASE_SERVICE_ACCOUNT`; never commit or send the key.
4. Deploy the project root through a private Git repository. The `netlify.toml` blocks direct public access to `/data/*` and the function source directory.
5. Add the deployed Netlify hostname and the custom domain to Firebase Authentication's authorized domains.
6. Sign in as the initial administrator, open **Migrar dados**, and select `data/shared-dashboard.json` and `data/shared-history.json` from the project folder. This replaces the online dashboard and history.

Only administrators can create accounts and manage users through **Usuários** (**Gerenciar usuários**): the list shows email and category, and separate actions change a password, change the `adm`/`consultor` category, or delete an account. Passwords are never listed. Password changes invalidate the account's refresh tokens; already-issued ID tokens may continue to allow Firestore access until they expire (up to one hour). If an administrator changes their own password, the current browser session is logged out and they must sign in again, but the ID-token limitation still applies to tokens already issued elsewhere. An administrator cannot delete their own account or demote/delete the last administrator. These operations and the user list are handled by the protected Netlify function using Firebase Admin SDK; the service account remains server-side. Consultants can read dashboard and ranking data, compare periods, and view saved history; Firestore rules deny their writes. Admin writes use a shared Firestore revision lock to reject overlapping edits and refresh the latest shared data when a conflict is detected. Publish the included rules, including access to `sharedMeta/version`, for this protection to work.
