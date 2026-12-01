#!/usr/bin/env bash
# 30/11: aviso RESERVA por e-mail (quando o próprio WhatsApp das automações cai e não dá pra avisar por lá).
# Abre um "issue" no GitHub com o rótulo "alerta" (criado pelo GitHub Actions) → o GitHub manda e-mail pro dono do repositório.
# Sem segredo e sem custo. Um aviso por problema: se já tem um aberto com o mesmo título, não manda de novo.
# Uso: alerta-email.sh abrir "Título" "Texto"   |   alerta-email.sh fechar "Título" "Texto de resolvido"
# Precisa de GH_TOKEN (permissão issues: write). Nunca coloca valores de venda no texto (repositório público).
set -u
ACAO="$1"; TITULO="$2"; TEXTO="${3:-}"; R="${GITHUB_REPOSITORY:-$REPO}"
gh api "repos/$R/labels" -f name=alerta -f color=D93F0B -f description="Aviso reserva por e-mail" >/dev/null 2>&1 || true
NUM=$(gh api "repos/$R/issues?labels=alerta&state=open&per_page=50" --jq ".[]|select(.title==\"$TITULO\")|.number" 2>/dev/null | head -1)
QUANDO=$(TZ=America/Bahia date '+%d/%m %H:%M')
if [ "$ACAO" = "abrir" ]; then
  if [ -n "$NUM" ]; then echo "aviso por e-mail já aberto (#$NUM)"; exit 0; fi
  gh api "repos/$R/issues" -f title="$TITULO" -f body="$TEXTO

$QUANDO · ${GITHUB_SERVER_URL:-https://github.com}/$R/actions/runs/${GITHUB_RUN_ID:-}" -f "labels[]=alerta" >/dev/null && echo "✅ aviso por e-mail enviado"
elif [ "$ACAO" = "fechar" ] && [ -n "$NUM" ]; then
  gh api "repos/$R/issues/$NUM/comments" -f body="✅ $TEXTO ($QUANDO)" >/dev/null
  gh api -X PATCH "repos/$R/issues/$NUM" -f state=closed >/dev/null && echo "✅ aviso por e-mail fechado (resolvido)"
fi
exit 0
