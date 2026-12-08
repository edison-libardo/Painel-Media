---
name: adaptacao-e-entrega
description: Calibra configuracoes de agentes e skills ao projeto, conduz validacao com o usuario e organiza entrega ou versionamento.
---

# Adaptacao e Entrega

1. Calibre agentes e skills conforme particularidades reais do projeto, como operação offline/local, ferramentas disponíveis e convenções existentes.
2. Preserve frontmatters YAML válidos e a cadeia de delegação entre o orquestrador e os agentes especializados.
3. Na revisão conjunta com o usuário, foque em aderência ao objetivo, pontos de atenção e validação prática.
4. Não considere a entrega concluída sem confirmação quando houver decisão de produto ou regra de negócio não especificada.
5. Antes do fechamento, revise o estado do workspace ou repositório com `git status` e `git diff`, quando aplicável.
6. Procure segredos, credenciais, arquivos temporários e artefatos acidentais. Remova ou exclua apenas itens claramente intermediários e dentro do escopo.
7. Prepare uma entrega limpa com resumo das mudanças, resultado das verificações e próximos passos, e deixe um commit explícito apenas quando solicitado pelo usuário.
