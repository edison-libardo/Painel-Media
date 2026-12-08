---
name: verificacao-e-testes
description: Executa validacoes de compilacao, sintaxe, testes e comportamentos reais conforme a linguagem e ferramentas do projeto.
---

# Verificacao e Testes

1. Detecte os comandos reais de verificação disponíveis no projeto: compilador, typechecker, linter, runner de testes, script de build ou execução local.
2. Após qualquer criação ou alteração de código, execute a menor validação que cubra a mudança e amplie a suíte apenas quando necessário.
3. Valide fluxos principais, casos de borda, entradas inválidas, tratamento de erros e saídas observáveis.
4. Não substitua testes reais por inspeção visual ou suposições.
5. Em caso de falha, registre comando executado, evidência objetiva, causa provável e correções necessárias.
6. Emita apenas um destes pareceres:
   - `APROVADO`: todas as verificações aplicáveis passaram;
   - `REPROVADO`: existe falha técnica ou evidência insuficiente para confirmar o comportamento.
7. Quando houver reprovação, devolva a implementação ao Engenheiro Implementador com diagnóstico acionável.
