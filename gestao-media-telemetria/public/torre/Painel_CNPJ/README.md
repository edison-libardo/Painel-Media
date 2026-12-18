# Painel Frota - Gestão de Abastecimentos

Aplicação estática para consultar e comparar abastecimentos da frota. Os dados são processados no navegador e não são enviados para um servidor.

## Como abrir

1. Abra `index.html` para acessar o resumo geral de abastecimentos.
2. Use o menu lateral para abrir `page2.html`, a página de **Análise de Volume e Preço Litro**.
3. Importe os arquivos CSV indicados na própria página.

Não é necessário instalar pacotes ou iniciar um servidor. A página de análise usa React 18 carregado por CDN, portanto deve ter acesso à internet para carregar a biblioteca.

## Arquivos da aplicação

| Arquivo | Responsabilidade |
| --- | --- |
| `index.html` | Página principal/resumo de abastecimentos |
| `styles.css` | Estilos da página principal |
| `app.js` | Importação e cálculos da página principal |
| `page2.html` | Estrutura da análise de volume e preço por litro |
| `analysis.css` | Estilos da análise de volume e preço |
| `dashboard.js` | Importação, filtros, agregações, tabelas, exportação e detalhamento |
| `README.md` | Documentação de uso |

As duas páginas possuem menu lateral compartilhado. Em computadores, o botão `☰` recolhe ou expande o menu. Em telas menores, o botão abre o menu sobre o conteúdo. A preferência de menu pode ser lembrada pelo navegador.

## Página principal - resumo de abastecimentos

### Importação do CSV

1. Selecione ou arraste o arquivo `.csv`.
2. O sistema localiza o cabeçalho mesmo que existam linhas informativas antes dele.
3. As colunas são identificadas pelos nomes:
   - `CNPJ Cliente`
   - `Litragem`
   - `Combustível`
   - `Valor Total`
   - `Data`
4. Datas devem estar em `DD/MM/AAAA`; horário pode ser incluído.

Exemplo de cabeçalho:

```csv
Data;CNPJ Cliente;Litragem;Combustivel;Valor Total
19/11/2026;27.736.323/0001-02;100,000;Diesel S10;700,00
```

### Combustíveis considerados

A página principal soma apenas:

- Diesel comum
- Diesel S10
- Diesel S10 aditivado

Linha com outro combustível, como gasolina ou Arla 32, não participa dos indicadores da página principal.

### Indicadores e cálculos

- **Volume abastecido:** soma das litragens consideradas.
- **Investimento:** soma dos valores totais considerados.
- **Preço médio por litro:** `Valor total ÷ Litragem`.
- **Abastecimentos:** quantidade de linhas válidas de abastecimento.

Exemplo:

| Quantidade | Valor |
| ---: | ---: |
| 100 L | R$ 700,00 |
| 150 L | R$ 1.110,00 |

Resultado:

- Volume: `250 L`
- Valor: `R$ 1.810,00`
- Preço médio: `R$ 1.810,00 ÷ 250 = R$ 7,24/L`

### Projeção mensal

A projeção usa os dias distintos existentes no arquivo:

1. Obtém a média de litros por dia registrado.
2. Obtém a média de valor por dia registrado.
3. Projeta a partir da data mais recente do arquivo até o último dia do mesmo mês.

Exemplo: após importar um mês com média de `1.000 L/dia` e `R$ 7.000,00/dia`, restando `10` dias no período projetado, a projeção estimada é:

- `10 × 1.000 = 10.000 L`
- `10 × R$ 7.000,00 = R$ 70.000,00`

O relatório precisa conter dados de um único mês.

### Abastecimento interno manual

Use o formulário lateral para lançar valores manualmente no CNPJ selecionado. Estão disponíveis:

- `27.736.323/0001-02`
- `27.736.323/0002-85`
- `27.736.323/0005-28`
- `27.736.323/0004-47`
- `27.736.323/0003-66`
- `27.736.323/0006-09`

Campos brasileiros são aceitos:

- Litros: `1.250,500`
- Valor: `8.450,00`

O campo de litros também aceita o ponto como separador decimal, por exemplo `1250.500`. O valor é convertido para o formato brasileiro sem multiplicar a litragem por mil.

Exemplo:

- Volume importado: `500 L`
- Lançamento manual no CNPJ selecionado: `250 L`
- Volume exibido: `750 L`

Os lançamentos manuais são somados aos dados importados, permanecem até uma nova importação ou limpeza e são gravados no armazenamento local quando permitido pelo navegador.

## Resumo por CNPJ - CSV da rede HG

Selecione ou arraste um ou mais arquivos `.csv` exportados pela rede HG. Os arquivos do lote são analisados e consolidados por CNPJ; a importação só substitui os dados atuais depois que todos os arquivos forem lidos com sucesso.

O painel usa as colunas fixas do relatório:

- E: produto
- F: quantidade em litros
- H: valor
- M: CNPJ da filial

Quantidade e valor usam ponto como separador decimal. Somente linhas cujo produto seja `OLEO DIESEL B S-10` entram nos totais; Arla, diesel aditivado e demais produtos são ignorados. A data da coluna A continua sendo usada para calcular a projeção mensal, que requer dados de um único mês. Os totais são processados localmente no navegador e a interface mostra o progresso da análise.

## Página de Análise de Volume e Preço Litro

### Arquivos necessários

Depois de abrir `page2.html`, importe:

1. **Transações:** CSV com os abastecimentos realizados pela frota.
2. **Analítico:** CSV com estabelecimento, cidade/UF, placa e dados da transação.

Ambos são obrigatórios para ativar a análise completa. Os arquivos são processados localmente e o navegador salva uma cópia local dos conteúdos.

### Estrutura mínima dos arquivos

O CSV de transações precisa localizar as seguintes informações:

- `Data`
- `CNPJ Cliente`
- `Estabelecimento`
- `Litragem`
- `Servico`
- `Combustivel`
- `Valor Total`
- `Preco Litro`
- `Transacao` é recomendada para cruzamento
- `Placa` é opcional

O CSV analítico precisa localizar:

- `Transacao`
- `Estabelecimento`
- `Cidade`
- `Litragem`
- `Combustivel`
- `Preco Transacao`
- `Valor Total`
- `Placa`
- `Motorista`
- `Data` e `Hora` podem ser usadas para histórico de preço
- `Transacao` é exigida no cabeçalho, mas pode estar vazia em uma linha; nesse
  caso, o pareamento alternativo do Detalhado depende de uma data disponível.

Exemplo de transação:

```csv
Data;CNPJ Cliente;Estabelecimento;Litragem;Servico;Combustivel;Valor Total;Preco Litro;Transacao;Placa
19/11/2026;27.736.323/0002-85;POSTO EXEMPLO;100,000;Abastecimento;Diesel S10;700,00;7,00;12345;ABC1234
```

Exemplo analítico:

```csv
Transacao;Estabelecimento;Cidade;Placa;Motorista;Litragem;Combustivel;Preco Transacao;Valor Total
12345;POSTO EXEMPLO;CIDADE / SC;ABC1234;JOAO;100,000;Diesel S10;7,00;700,00
```

O sistema aceita ponto e vírgula como separador, ignora linhas de totais e rejeita litros não positivos ou valores inválidos.

Os exemplos acima são fixtures representativas do esquema documentado. Não há CSV bruto de produção TruckPag neste workspace, portanto eles não comprovam a validação contra um arquivo real.

### Arquivo adicional: Assinando

Além de **Transações** e **Analítico**, o painel aceita um CSV **Assinando** com as colunas na ordem A–K. Transações e Analítico continuam obrigatórios para abrir os painéis; Assinando é opcional e seus abastecimentos são acrescentados ao mesmo consolidado.

| Coluna | Campo | Uso |
| --- | --- | --- |
| A | Data | Data e hora do abastecimento |
| B | Placa | Placa do veículo |
| C–D | — | Ignoradas |
| E | Produto | Identifica Diesel ou Arla 32 |
| F | Quantidade | Quantidade abastecida |
| G | Unidade | Deve representar litros (`L`, `LT`, `LTS`, `LITRO` ou `LITROS`) |
| H | Valor | Valor total do abastecimento |
| I | Posto | Nome usado para conciliar cidade/UF |
| J | Motorista | Motorista do abastecimento |
| K | — | Ignorada |

O preço por litro de cada linha é calculado como `Valor ÷ Quantidade`. A data aceita `DD/MM/AAAA` com horário opcional, incluindo segundos. São reconhecidos delimitadores ponto e vírgula ou vírgula, números decimais com ponto ou vírgula e campos entre aspas.

O painel soma os registros Assinando aos abastecimentos de Transações nos indicadores e detalhes. O Analítico continua servindo para enriquecer a localização e o histórico de preço dos registros de Transações; não é somado novamente como uma terceira cópia. Linhas Assinando não informam CNPJ e, por isso, entram em **Todas as filiais**, mas não em uma filial específica. Dentro dos arquivos Assinando, cada registro é deduplicado pela combinação de todas as colunas A–K; C, D e K continuam sem efeito nos cálculos, mas diferenças nelas representam registros distintos. Novas importações acrescentam apenas registros inéditos ao conjunto local. Os dados são restaurados ao reabrir a página e permanecem salvos até **Limpar dados**. Adicionar Assinando ou substituir Transações/Analítico mantém as outras planilhas carregadas. O cadastro de postos mantém somente nome, cidade e UF necessários à conciliação, sem expor CNPJ ou e-mail na interface.

O nome do posto é comparado sem diferença de acentos, caixa e prefixo `POSTO`. Durante a importação Assinando, postos sem correspondência abrem uma janela para informar cidade e UF antes de concluir o processamento; essas associações ficam salvas no navegador e são reutilizadas nas próximas importações. Cancelar a janela interrompe apenas a importação atual e preserva os dados já carregados. Linhas de produtos fora de Diesel/Arla 32 são ignoradas e contabilizadas; datas, valores, quantidades, postos ou unidades inválidos interrompem a importação e preservam os dados válidos já carregados. Linhas repetidas dentro do mesmo arquivo ou de importações anteriores são ignoradas, e a tela informa quantas linhas novas foram acrescentadas e quantas duplicatas foram descartadas.

Na página de análise, os dados de preço do CSV Analítico e do Assinando são apresentados juntos:

- **Melhor/pior preço por UF:** considera o menor e o maior preço por litro encontrado por UF nos arquivos Analítico e Assinando.
- **TOP 3 por UF:** usa o preço e a data/hora disponíveis nos dois arquivos. Para cada posto, considera o mês completo e seleciona o abastecimento mais recente desse mês.
- **Variação do preço por posto:** compara a última transação do posto com a ocorrência anterior que tenha preço diferente.

## Combustíveis da análise

O filtro **Combustível** oferece:

- `Diesel (todos os tipos)`
- `Arla 32`

No diesel são considerados:

- Diesel comum
- Diesel S10
- Diesel aditivado
- Diesel S10 aditivado

## Filtros da visão geral

### Combustível

Limita todos os indicadores e tabelas ao tipo selecionado.

Exemplo: ao selecionar `Arla 32`, os indicadores deixam de considerar abastecimentos de diesel e passam a usar apenas linhas de Arla 32.

### CNPJ filial

Limita as entradas pelo campo `CNPJ Cliente` do CSV de transações.

Exemplo:

- `Todas as filiais`: soma todas as filiais.
- `27.736.323/0002-85`: soma somente essa filial.

O CSV Analítico não possui CNPJ e Assinando também não informa a filial; esses dados não são usados para selecionar uma filial específica. A comparação de variação de preço não muda ao alterar o CNPJ.

### UF / região

Limita os resultados pelas unidades federativas presentes no painel.

Todas as opções disponíveis são:

`AC`, `AL`, `AP`, `AM`, `BA`, `CE`, `DF`, `ES`, `GO`, `MA`, `MT`, `MS`, `MG`, `PA`, `PB`, `PR`, `PE`, `PI`, `RJ`, `RN`, `RS`, `RO`, `RR`, `SC`, `SP`, `SE` e `TO`.

Exemplo: ao selecionar `SC`, são exibidos:

- Volume abastecido em postos localizados em SC.
- Valor desses abastecimentos.
- Preço médio por litro calculado apenas sobre esses dados.
- Tabelas e rankings do estado selecionado.

Quando não há dados, a tabela informa que não existem transações para os filtros selecionados.

### Marcador utilitarios

O marcador inicia selecionado e controla a inclusão das placas:

- `EMP000`
- `EMP0000`
- `RAH0I63`
- `SFI4F04`
- `FZJ3C73`
- `QJW8426`
- `TPN2E04`
- `SXV3D91`

Quando marcado:

- As placas utilitárias participam dos KPIs.
- Participam das tabelas.
- Participam dos detalhamentos.

Quando desmarcado:

- Essas placas são removidas dos cálculos.
- Os indicadores são recalculados.
- A aba detalhada pode mostrar menos linhas ou nenhum registro.

Exemplo: considerando `216.897,084 L` e `R$ 1.443.485,26` com o marcador marcado:

- Preço médio = `R$ 1.443.485,26 ÷ 216.897,084 = R$ 6,65/L`, aproximadamente.
- Ao desmarcar o marcador, se permanecerem `216.635,084 L` e `R$ 1.441.813,70`, o preço médio passa a ser recalculado sobre esses novos totais.

## Indicadores principais

### Volume abastecido

Soma todas as litragens selecionadas pelos filtros.

Fórmula:

```text
volume = soma(litragem das entradas válidas)
```

### Valor total

Soma todos os valores totais das entradas selecionadas.

### Preço médio / litro

É um preço médio ponderado pelo volume:

```text
preço médio = valor total ÷ volume
```

Não é a média simples dos preços de cada posto.

Exemplo correto:

| Posto | Litros | Preço | Valor |
| --- | ---: | ---: | ---: |
| A | 100 L | R$ 6,00 | R$ 600,00 |
| B | 10 L | R$ 8,00 | R$ 80,00 |

- Média simples dos preços: `R$ 7,00/L`
- Preço médio ponderado: `R$ 680,00 ÷ 110 L = R$ 6,18/L`

## Variação do preço por posto

Esta tabela usa o histórico do CSV analítico.

Para cada combinação de:

- Estabelecimento
- Combustível
- Nome do combustível
- Cidade
- UF

o painel identifica:

1. A última transação válida.
2. A ocorrência anterior mais próxima que tenha preço diferente.

Exemplo:

| Data | Preço |
| --- | ---: |
| 01/11/2026 | R$ 6,20 |
| 10/11/2026 | R$ 6,20 |
| 19/11/2026 | R$ 6,50 |

A comparação final é `R$ 6,20 → R$ 6,50`, com aumento de `R$ 0,30/L`. Datas intermediárias com o mesmo preço não são usadas como comparação anterior.

A tabela apresenta:

- `Anterior`: preço da transação anterior diferente.
- `Atual`: preço da última transação.
- `Variação`: redução, aumento ou sem alteração.
- `Última transação`: data da maior transação encontrada.
- `Transação anterior`: data do preço usado na comparação.

### Interpretação dos sinais

- Seta `↓` e verde: redução de preço.
- Seta `↑` e vermelho: aumento de preço.
- Seta `—`: preço sem alteração.

### Controles da tabela

- **Recolher / Expandir:** oculta ou exibe o conteúdo do painel de variação.
- **Linhas:** 10, 20, 50 ou todas por página.
- **Setas:** navegam para a página anterior ou próxima. Abaixo da tabela, o contador mostra a página atual e o total, por exemplo `Página 2 de 4`. As setas ficam desativadas no início e no fim.
- **Variação:** alterna a ordem verde-vermelho ou vermelho-verde.
- **Última transação:** alterna entre mais recente primeiro e mais antiga primeiro.

Ao clicar em um cabeçalho de ordenação pela segunda vez, a direção é invertida.

O filtro de CNPJ não altera esta tabela porque o CSV analítico não contém CNPJ. Combustível, UF e marcador utilitarios continuam sendo aplicados.

## Volume por posto

A tabela mostra, para cada estabelecimento:

- Nome
- Cidade/UF
- Quantidade de abastecimentos
- Volume
- Valor total
- Preço médio por litro
- Participação percentual no volume total

A participação é calculada por:

```text
participação = volume do posto ÷ volume total considerado
```

Exemplo:

- Volume total: `1.000 L`
- Volume do posto: `250 L`
- Participação: `25%`

O campo **Linhas** permite 10, 20, 30 ou todos os postos. O limite não altera os indicadores gerais.

Use **Recolher** no cabeçalho para ocultar a tabela e **Expandir** para exibi-la novamente. Recolher a tabela não altera os filtros, os KPIs nem os cálculos.

## Bomba Interna

A linha fixa **Bomba Interna** é criada a partir do CSV analítico.

Ela exige:

- Estabelecimento normalizado como `BOMBA INTERNA - LIBARDO TRANSPORTES E DISTRIBUICAO`
- Identificador da transação
- Litragem
- Preço da transação
- Valor total

A Bomba Interna:

- Aparece fixa no topo da tabela.
- Não conta no limite de linhas externas.
- Segue o filtro de combustível.
- Segue o filtro de UF.
- Segue o marcador utilitarios.
- Entra no volume, valor e quantidade dos KPIs.
- Não recebe filtro de CNPJ, pois o CSV analítico não possui essa informação.

Exemplo:

- 20 postos externos somam `1.000 L`.
- Bomba Interna soma `100 L`.
- KPI de volume: `1.100 L`.

Quando o mesmo identificador existe nos dois arquivos, ele é contado uma vez no cálculo consolidado.

## Melhor e pior preço por UF

### Menor e maior preço literal

Os painéis **Melhor preço por UF** e **Pior preço por UF** usam diretamente o campo `Preco Transacao` do CSV analítico:

- Melhor: menor preço encontrado na UF.
- Pior: maior preço encontrado na UF.

Cada UF com preços válidos nos dados filtrados mostra um melhor posto e um pior posto. A seleção do filtro de UF limita quais UFs são consideradas.

## TOP 3 por UF

O **TOP 3 por UF** considera o mês completo da última data válida disponível no CSV analítico e compara o preço por litro da transação mais recente de cada posto nesse mês.

Exemplo:

- Última data válida disponível: `19/11/2026`
- Janela mensal: `01/11/2026` a `19/11/2026`
- Apenas a última transação de cada posto nesse mês é usada.
- Os três menores preços por UF são exibidos.

O painel mostra:

- UF
- Posição
- Estabelecimento
- Cidade
- Preço por litro
- Data da transação

### Exportar TOP 3

Clique em **Exportar TOP 3** para baixar um CSV com:

- UF
- Posição
- Estabelecimento
- Cidade
- Preço por litro
- Data da transação

A exportação respeita os filtros atuais de combustível, CNPJ e UF. O nome do arquivo contém os filtros e a data da exportação. O botão fica desabilitado quando não há dados.

Exemplo de arquivo exportado:

```csv
"UF";"Posição";"Estabelecimento";"Cidade";"Preço por litro";"Data da transação"
"SC";"1";"POSTO EXEMPLO";"CIDADE";"6,20";"19/11/2026"
```

## Abas Visão geral e Detalhado

As abas aparecem depois que os dois arquivos são importados.

- `Visão geral`: KPIs, variação de preços, volume por posto e rankings.
- `Detalhado`: uma tabela consolidada por placa, com contagens, litros e valores discriminados por origem e combustível.

O bloco detalhado possui controle próprio:

- `Recolher`: oculta a tabela, mantendo os KPIs.
- `Expandir`: mostra a tabela novamente.

Na visão geral, os blocos **Volume por posto**, **Melhor preço por UF**, **Pior preço por UF** e **TOP 3 por UF** também possuem controles independentes de recolher/expandir. É possível, por exemplo, recolher os rankings regionais e manter visível a tabela de volume. Os dados e filtros permanecem inalterados.

## Aba Detalhado

A tabela apresenta uma única linha por placa. Motoristas associados aparecem juntos
na coluna **Motorista(s)** e não particionam os totais. Placas não informadas são
agrupadas como `Não informada`.

Cada combinação de origem e combustível mostra quantidade de abastecimentos,
litros e valor. Os totais dessas quatro combinações são apresentados nos cartões;
o marcador **utilitarios** controla sua inclusão.

- **Cartão TruckPag** (`cartão-truckpag`): origem comum aos arquivos Transações
  e Analítico. Para o Detalhado, IDs opacos não vazios (trim, sem conversão
  numérica) são deduplicados: Transações é canônica quando há o mesmo ID, e
  IDs Analíticos novos entram uma vez. IDs diferentes nunca são unidos.
  Quando um lado não tem ID, o pareamento alternativo exige correspondência
  única por dia, estabelecimento normalizado, placa, combustível, litragem e
  valor. Linhas Analíticas sem identidade suficiente ou com colisão são
  excluídas do total e sua quantidade é informada no próprio Detalhado.
- **Á Prazo** (`a-prazo`): registros importados do arquivo Assinando.

Os totais gerais e por placa usam Transações mais Assinando, uma vez por registro.
O fluxo separado **Bomba Interna** na visão geral continua baseado nos registros
analíticos correspondentes e não constitui uma terceira origem nesta tabela.

## Compartilhamento de dados e persistência

Os dois CSVs são armazenados no `localStorage` do navegador.

Isso permite:

- Restaurar os dois arquivos ao recarregar a página.
- Reter o nome dos arquivos.
- Reter o estado visual da interface.
- Reter lançamentos manuais da página principal.

Comportamentos importantes:

- Importar um novo CSV substitui o arquivo do mesmo tipo.
- `Limpar dados` remove os arquivos carregados e seus dados da análise atual.
- Na análise, `Limpar dados` remove a cópia persistida dos dois CSVs.
- Dados não são enviados para servidor.
- O armazenamento depende das permissões e capacidade do navegador.
- Limpar o armazenamento do navegador remove os dados persistidos.

Se houver falha ao salvar ou restaurar, a página mostra uma mensagem de alerta na área de importação.

## Tema claro e escuro

O botão `☾` ativa o modo escuro. O botão `☀` retorna ao modo claro.

O tema é apenas visual:

- Não altera os números.
- Não altera filtros.
- Não altera a importação.
- É lembrado pelo navegador.

## Exportação e limpeza

### Exportar TOP 3

Disponível na aba Visão geral. Baixa um CSV separado por ponto e vírgula com os três menores preços por posto dentro da janela definida.

### Limpar dados

Remove da memória da página:

- CSV de transações
- CSV analítico
- Estado do painel associado aos arquivos
- Dados persistidos no navegador

Após a limpeza, a página volta ao estado aguardando a importação dos dois arquivos.

## Mensagens de erro

Os erros são apresentados acima dos cards de importação.

Exemplos:

- CSV sem o cabeçalho necessário.
- Arquivo sem linhas válidas de abastecimento.
- Litragem menor ou igual a zero.
- Valor não numérico ou negativo.
- Bomba Interna sem preço válido no CSV analítico.
- Falha ao ler ou salvar no navegador.
- Falha ao restaurar dados previamente armazenados.

## Exemplos práticos de uso

### Comparar duas filiais em SC

1. Selecione `Diesel (todos os tipos)`.
2. Selecione uma filial no filtro CNPJ.
3. Selecione `SC`.
4. Consulte o volume, valor e preço médio.
5. Repita com outra filial.

### Verificar uma placa específica

1. Abra `Detalhado`.
2. Localize a placa na tabela única.
3. Consulte os valores em `Cartão TruckPag` e `Á Prazo`, separando Diesel e Arla 32.
4. Confira quantidade, litros e valor de cada combinação.

### Investigar um aumento de preço

1. Consulte `Variação do preço por posto`.
2. Procure indicador vermelho com seta `↑`.
3. Compare `Anterior` e `Atual`.
4. Use `Última transação` e `Transação anterior` para confirmar as datas.

### Validar a Bomba Interna

1. Selecione o combustível correspondente.
2. Selecione a UF da bomba.
3. Consulte a linha fixa `BOMBA INTERNA`.
4. Compare volume e preço médio com os totais.
5. Deixe CNPJ como `Todas as filiais`, pois o analítico não informa filial.

### Confirmar o TOP 3

1. Selecione combustível e UF.
2. Consulte o mês completo informado no painel.
3. Verifique a data da última transação.
4. Confirme que a posição 1 é o menor preço.
5. Use `Exportar TOP 3` para salvar o ranking.
