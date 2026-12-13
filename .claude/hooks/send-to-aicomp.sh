#!/bin/bash
# Forward Claude Code hook events to ENCEP. Hook delivery must never block Claude.
INPUT=$(cat)
HOOK_SECRET="${ENCEP_HOOK_SECRET:-${AICOMP_HOOK_SECRET:-}}"
if [ -z "$HOOK_SECRET" ]; then
  exit 0
fi

curl --silent --show-error --max-time 3 \
  --request POST http://127.0.0.1:4000/hooks/event \
  --header 'Content-Type: application/json' \
  --header "Authorization: Bearer ${HOOK_SECRET}" \
  --data-binary "$INPUT" \
  >/dev/null 2>&1 || true
exit 0
