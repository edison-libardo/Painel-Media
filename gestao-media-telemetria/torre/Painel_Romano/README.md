# Painel Romano

Painel local para converter imagens e tabelas de programação de carregamento em mensagens prontas para compartilhar. O OCR e o modelo em português ficam embutidos no arquivo final; depois de gerado, não precisa de servidor nem de conexão com a internet.

## Uso no projeto Libardo

Na raiz de `gestao-media-telemetria`, instale as dependências e inicie o ambiente integrado:

```sh
npm install
npm run dev
```

Para publicar, execute `npm run build` na raiz do projeto Libardo. O build compila este painel como um único HTML em sua pasta `dist/`, copia-o para `public/torre/Painel_Romano/` e o publica em `dist/torre/Painel_Romano/`. Esse HTML inclui o OCR e o modelo em português para uso offline. Confira os campos reconhecidos antes de copiar, pois imagens pequenas ou pouco nítidas podem gerar erros de OCR.

O fundo do palácio é incluído no HTML. O arco superior e o piso/base mantêm suas proporções; entre eles, uma faixa lateral de colunas se repete verticalmente para acompanhar páginas longas sem esticar a cena inteira. A parede central dessa faixa é suavizada para evitar emendas e linhas repetidas.

Para validar as regras de parsing, execute na raiz do projeto:

```sh
node --test torre/Painel_Romano/src/parser.test.js
```

O OCR em português é executado localmente no navegador. As imagens não são enviadas a nenhum servidor.

## Uso

- Envie uma imagem, arraste-a para a área indicada ou cole um print.
- Também é possível colar uma tabela com cabeçalhos e colunas separados por tabulação, `|` ou `;`. Inclua a referência de coleta antes do cabeçalho quando houver (ex.: `SEXTA-FEIRA 04/12`).
- Confira e corrija os campos reconhecidos antes de copiar a mensagem. No destino, o painel remove a origem e o primeiro `X`, mantendo a cidade/rota que vem depois; se não houver `X`, mantém o valor original.
- Cada linha da tabela gera uma mensagem. A origem inclui o **Cliente**, e o frete vem exclusivamente de **Valor FF** (não de Frete CTE).
