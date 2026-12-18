# Mapas da equipe

Primeira versão de uma ferramenta de mapas mentais para GitHub Pages em `https://sites.karenabecia.com.br/interno/mapas-mentais/`, com dados no projeto Supabase consolidado da Escola Karen Abecia (`wlrhefombygibmnluqck`). O frontend é estático e usa a chave **publicável** do projeto. Nenhuma senha ou chave de serviço fica no repositório.

## Funcionalidades

- Login com e-mail e senha e recuperação por e-mail.
- Lista com busca, classificação por nome ou edição, filtro “apenas meus mapas” e link direto para cada mapa.
- Editor de tópicos em mapa ou esboço; cor, negrito, link e responsável por tópico.
- Pan, zoom, criação e exclusão de tópicos; salvamento automático.
- Exportação PNG da visualização atual.
- Link público revogável, com leitura apenas via função SQL que valida um token aleatório.

Todos os membros ativos do app podem ler e editar qualquer mapa. Somente administradores do Supabase concedem acesso ao app. Não há cadastro público na interface.

## Implantação do banco

1. Conferir backup e estado atual do projeto Black26 e ensaiar a migration em ambiente de teste. A migration está em `supabase/migrations/20261218232300_mapas.sql`.
2. Aplicar a migration versionada no projeto consolidado.
3. Em **Project Settings → Data API**, adicionar o schema `mapas` aos schemas expostos e manter **Automatically expose new tables** desligado. Conferir novamente os grants após essa alteração.
4. Associar os quatro integrantes informados pela responsável à tabela `mapas.members` por procedimento administrativo. As contas já existem e têm senha no Auth compartilhado. Exemplo de SQL, substituindo os valores de forma segura:

   ```sql
   insert into mapas.members (user_id, display_name)
   select id, 'Nome da pessoa' from auth.users where email = 'pessoa@empresa.com'
   on conflict (user_id) do update set display_name = excluded.display_name, active = true;
   ```

5. Em **Authentication → URL Configuration**, permitir a URL final do GitHub Pages para recuperação de senha. Como o Auth é compartilhado com outros apps, preservar as demais URLs e configurações.
6. Testar login, recusa de usuário sem vínculo, leitura e escrita entre membros, recusa para usuário de outro app, leitura anônima apenas com token público válido, e revogação do link.

## Publicação do frontend

Publique `index.html`, `styles.css`, `app.js` e `config.js` na raiz do site GitHub Pages. O roteamento usa o fragmento da URL (`#/map/<id>` e `#/public/<token>`), para abrir mapas diretamente em hospedagem estática.

## Limites desta versão

- “Responsável” é um campo de texto. Vincular ao cadastro de membros exige a decisão sobre o diretório de pessoas da equipe.
- Edições simultâneas no mesmo mapa usam controle de versão e evitam sobrescrever silenciosamente outra edição. Quando há conflito, o editor pede para recarregar; ainda não há mesclagem em tempo real.
- A migration não foi aplicada ao projeto de produção nesta entrega local.

