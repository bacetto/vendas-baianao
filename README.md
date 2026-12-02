# vendas-baianao
## Acesso aos painéis (02/12/2026)
- Painel Vendas ao vivo, Análise, Lojas e Central de Automações: login pelo **Porteiro** (`porteiro/`, Cloudflare Worker) — usuário + senha + código do Google Authenticator, um acesso por pessoa.
- Os dados desses painéis são cifrados com a chave forte `DADOS_CHAVE` (secret), que só o Porteiro entrega. Portes e Vendas por Categoria continuam com `PAINEL_SENHA`.
- **Central de Automações**: o conteúdo fica selado em `automacoes/central.enc`. Não edite `automacoes/index.html` (é só a casca). Pra editar: veja o topo de `automacoes/selo.mjs` (workflow "Ler Central" + `node automacoes/selo.mjs selar`).
