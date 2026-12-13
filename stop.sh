#!/usr/bin/env bash
# Stop all AIComp development services: dashboard, orchestrator, PostgreSQL, and Redis.
# Usage: bash stop.sh
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

is_aicomp_dev_process() {
  local pid="$1"
  local command_line process_cwd
  [[ -r "/proc/$pid/cmdline" && -d "/proc/$pid" ]] || return 1
  command_line="$(ps -p "$pid" -o args= 2>/dev/null || true)"
  process_cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"
  [[ "$process_cwd" == "$ROOT_DIR" && "$command_line" == *pnpm*dev* ]]
}

signal_tree() {
  local signal="$1"
  local parent="$2"
  local child
  if command -v pgrep >/dev/null 2>&1; then
    while IFS= read -r child; do
      [[ -n "$child" ]] && signal_tree "$signal" "$child"
    done < <(pgrep -P "$parent" 2>/dev/null || true)
  fi
  kill "-$signal" "$parent" 2>/dev/null || true
}

stop_process_from_file() {
  local pid_file="$1"
  local grace_seconds="$2"
  local pid
  [[ -f "$pid_file" ]] || return 0
  pid="$(cat "$pid_file")"
  if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null && is_aicomp_dev_process "$pid"; then
    printf '[stop] Menghentikan proses %s (PID %s)...\n' "$pid_file" "$pid"
    signal_tree TERM "$pid"
    for _ in $(seq 1 "$grace_seconds"); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
    if kill -0 "$pid" 2>/dev/null; then
      signal_tree KILL "$pid"
    fi
    printf '[stop] Proses %s dihentikan.\n' "$pid_file"
  else
    printf '[stop] PID di %s tidak aktif/tidak cocok; proses tersebut tidak disentuh.\n' "$pid_file"
  fi
  rm -f "$pid_file"
}

# The worker's own shutdown budget is 30 seconds; allow 35 seconds before force-kill.
stop_process_from_file .aicomp-dev.pid 10
stop_process_from_file .aicomp-worker.pid 35

command -v docker >/dev/null 2>&1 || {
  printf '[stop] Docker tidak ditemukan; PostgreSQL dan Redis mungkin masih berjalan.\n' >&2
  exit 1
}

printf '[stop] Menghentikan seluruh layanan AIComp di Docker Compose...\n'
docker compose stop

printf '[stop] Selesai. Dashboard, orchestrator, PostgreSQL, dan Redis sudah diminta berhenti.\n'
printf '[stop] Data database tetap tersimpan di Docker volumes.\n'
