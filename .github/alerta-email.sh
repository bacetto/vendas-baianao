#!/usr/bin/env bash
# 30/11: aviso RESERVA por e-mail (quando o próprio WhatsApp das automações cai e não dá pra avisar por lá).
# Abre um "issue" no GitHub com o rótulo "alerta" → o GitHub manda e-mail pro dono do repositório.
# Sem segredo e sem custo. Um aviso por problema: se já tem um aberto com o mesmo título, não manda de novo.
# Uso: alerta-email.sh abrir "Título" "Texto"   |   alerta-email.sh fechar "Título" "Texto de resolvido"
# Precisa de GH_TOKEN (permissão issues: write). Nunca coloca valores de venda no texto (repositório público).
set -u
ACAO="$1"; TITULO="$2"; TEXTO="${3:-}"; R="${GITHUB_REPOSITORY:-$REPO}"
gh label create alerta -R "$R" --color D93F0B --description "Aviso reserva por e-mail" >/dev/null 2>&1 || true
NUM=$(gh issue list -R "$R" --label alerta --state open --limit 50 --json number,title --jq ".[]|select(.title==\"$TITULO\")|.number" 2>/dev/null | head -1)
if [ "$ACAO" = "abrir" ]; then
  if [ -n "$NUM" ]; then echo "aviso por e-mail já aberto (#$NUM)"; exit 0; fi
  gh issue create -R "$R" --label alerta --title "$TITULO" --body "$TEXTO

$(TZ=America/Bahia date '+%d/%m %H:%M') · ${GITHUB_SERVER_URL:-https://github.com}/$R/actions/runs/${GITHUB_RUN_ID:-}" >/dev/null && echo "✅ aviso por e-mail enviado"
elif [ "$ACAO" = "fechar" ] && [ -n "$NUM" ]; then
  gh issue close "$NUM" -R "$R" --comment "✅ $TEXTO ($(TZ=America/Bahia date '+%d/%m %H:%M'))" >/dev/null && echo "✅ aviso por e-mail fechado (resolvido)"
fi
exit 0
