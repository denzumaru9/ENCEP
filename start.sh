#!/usr/bin/env bash
# AIComp local development launcher.
# Run from the repository root with: bash start.sh

set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

log() { printf '\n[start] %s\n' "$*"; }
fail() { printf '\n[start] ERROR: %s\n' "$*" >&2; exit 1; }

is_aicomp_dev_process() {
  local pid="$1"
  local command_line process_cwd
  [[ -r "/proc/$pid/cmdline" && -d "/proc/$pid" ]] || return 1
  command_line="$(ps -p "$pid" -o args= 2>/dev/null || true)"
  process_cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"
  [[ "$process_cwd" == "$ROOT_DIR" && "$command_line" == *pnpm*dev* ]]
}

dotenv_value() {
  local file="$1" key="$2" line value
  [[ -f "$file" ]] || return 0
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" =~ ^[[:space:]]*# ]] && continue
    if [[ "$line" =~ ^[[:space:]]*$key[[:space:]]*=(.*)$ ]]; then
      value="${BASH_REMATCH[1]}"
      value="${value%$'\r'}"
      value="${value#\"}"; value="${value%\"}"
      value="${value#\'}"; value="${value%\'}"
      printf '%s' "$value"
      return 0
    fi
  done < "$file"
}

for pid_file in .aicomp-dev.pid .aicomp-worker.pid; do
  if [[ -f "$pid_file" ]]; then
    EXISTING_PID="$(cat "$pid_file")"
    if [[ "$EXISTING_PID" =~ ^[0-9]+$ ]] && kill -0 "$EXISTING_PID" 2>/dev/null && is_aicomp_dev_process "$EXISTING_PID"; then
      fail "Layanan AIComp tampaknya sudah berjalan (PID $EXISTING_PID). Gunakan bash stop.sh sebelum memulai ulang."
    fi
    rm -f "$pid_file"
  fi
done

command -v node >/dev/null 2>&1 || fail "Node.js tidak ditemukan. Gunakan environment Node.js 22 atau lebih baru."
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
(( NODE_MAJOR >= 22 )) || fail "AIComp membutuhkan Node.js 22 atau lebih baru (terdeteksi: $(node --version))."

# Respect packageManager in package.json without requiring a globally installed pnpm shim.
EXPECTED_PNPM_VERSION="$(node -e 'const p=require("./package.json"); const m=p.packageManager || ""; const match=m.match(/^pnpm@(\d+\.\d+\.\d+)/); if (!match) process.exit(1); process.stdout.write(match[1])' 2>/dev/null)" || fail "package.json tidak menetapkan versi pnpm yang valid."
if command -v pnpm >/dev/null 2>&1; then
  INSTALLED_PNPM_VERSION="$(pnpm --version 2>/dev/null || true)"
  if [[ "$INSTALLED_PNPM_VERSION" != "$EXPECTED_PNPM_VERSION" ]]; then
    command -v corepack >/dev/null 2>&1 || fail "pnpm $EXPECTED_PNPM_VERSION diperlukan, tetapi versi aktif adalah '$INSTALLED_PNPM_VERSION' dan Corepack tidak tersedia."
    log "Menggunakan Corepack untuk pnpm $EXPECTED_PNPM_VERSION (versi global tidak cocok)."
    pnpm() { corepack pnpm "$@"; }
  fi
elif command -v corepack >/dev/null 2>&1; then
  log "pnpm belum aktif; menggunakan Corepack untuk pnpm $EXPECTED_PNPM_VERSION."
  pnpm() { corepack pnpm "$@"; }
else
  fail "pnpm dan Corepack tidak ditemukan. Aktifkan Corepack atau pasang pnpm $EXPECTED_PNPM_VERSION."
fi
ACTIVE_PNPM_VERSION="$(pnpm --version 2>/dev/null || true)"
[[ "$ACTIVE_PNPM_VERSION" == "$EXPECTED_PNPM_VERSION" ]] || fail "pnpm $EXPECTED_PNPM_VERSION tidak dapat diaktifkan (terdeteksi: $ACTIVE_PNPM_VERSION)."

command -v docker >/dev/null 2>&1 || fail "Docker CLI tidak ditemukan."
command -v curl >/dev/null 2>&1 || fail "curl tidak ditemukan; diperlukan untuk health check layanan."
docker info >/dev/null 2>&1 || fail "Docker daemon belum aktif atau tidak dapat diakses."

log "Memeriksa file environment"
if [[ ! -f .env ]]; then
  [[ -f .env.example ]] || fail "File .env.example tidak ditemukan."
  cp .env.example .env
  fail "File .env dibuat dari .env.example. Isi AICOMP_AUTH_SECRET dengan secret acak minimal 32 karakter, lalu jalankan ulang."
fi

mkdir -p apps/orchestrator apps/web
if [[ ! -f apps/orchestrator/.env ]]; then
  cp .env apps/orchestrator/.env
  log "Membuat apps/orchestrator/.env dari konfigurasi root."
fi
if [[ ! -f apps/web/.env.local ]]; then
  [[ -f apps/web/.env.example ]] || fail "File apps/web/.env.example tidak ditemukan."
  cp apps/web/.env.example apps/web/.env.local
  log "Membuat apps/web/.env.local dari contoh."
fi

ROOT_DATABASE_URL="$(dotenv_value .env DATABASE_URL)"
ORCHESTRATOR_DATABASE_URL="$(dotenv_value apps/orchestrator/.env DATABASE_URL)"
[[ -n "$ROOT_DATABASE_URL" ]] || fail "DATABASE_URL tidak ditemukan di .env root."
[[ -n "$ORCHESTRATOR_DATABASE_URL" ]] || fail "DATABASE_URL tidak ditemukan di apps/orchestrator/.env."
[[ "$ROOT_DATABASE_URL" == "$ORCHESTRATOR_DATABASE_URL" ]] || fail "DATABASE_URL root dan Orchestrator berbeda. Samakan keduanya agar Prisma dan aplikasi memakai database yang sama."

ROOT_AUTH_SECRET="$(dotenv_value .env AICOMP_AUTH_SECRET)"
ORCHESTRATOR_AUTH_SECRET="$(dotenv_value apps/orchestrator/.env AICOMP_AUTH_SECRET)"
[[ -n "$ROOT_AUTH_SECRET" && "$ROOT_AUTH_SECRET" == "$ORCHESTRATOR_AUTH_SECRET" ]] || fail "AICOMP_AUTH_SECRET root dan Orchestrator harus sama dan tidak boleh kosong."
if (( ${#ROOT_AUTH_SECRET} < 32 )); then
  fail "AICOMP_AUTH_SECRET harus berupa secret acak minimal 32 karakter. Jangan gunakan nilai contoh."
fi

ROOT_WORKER_ENABLED="$(dotenv_value .env AICOMP_BACKGROUND_WORKER_ENABLED)"
ORCHESTRATOR_WORKER_ENABLED="$(dotenv_value apps/orchestrator/.env AICOMP_BACKGROUND_WORKER_ENABLED)"
ROOT_WORKER_ENABLED="${ROOT_WORKER_ENABLED:-true}"
ORCHESTRATOR_WORKER_ENABLED="${ORCHESTRATOR_WORKER_ENABLED:-true}"
ORCHESTRATOR_PORT="$(dotenv_value .env AICOMP_ORCHESTRATOR_PORT)"
ORCHESTRATOR_PORT="${ORCHESTRATOR_PORT:-4000}"
[[ "$ORCHESTRATOR_PORT" =~ ^[0-9]{1,5}$ ]] || fail "AICOMP_ORCHESTRATOR_PORT harus berupa angka antara 1 dan 65535."
ORCHESTRATOR_PORT=$((10#$ORCHESTRATOR_PORT))
(( ORCHESTRATOR_PORT >= 1 && ORCHESTRATOR_PORT <= 65535 )) || fail "AICOMP_ORCHESTRATOR_PORT harus berada antara 1 dan 65535."
[[ "$ROOT_WORKER_ENABLED" == "$ORCHESTRATOR_WORKER_ENABLED" ]] || fail "AICOMP_BACKGROUND_WORKER_ENABLED root dan Orchestrator berbeda. Samakan agar mode worker yang diperiksa sama dengan mode yang dijalankan."
[[ "$ROOT_WORKER_ENABLED" == "true" || "$ROOT_WORKER_ENABLED" == "false" ]] || fail "AICOMP_BACKGROUND_WORKER_ENABLED hanya boleh true atau false."

log "Memastikan dependensi workspace sesuai lockfile"
pnpm install --frozen-lockfile

log "Menyalakan PostgreSQL dan Redis"
docker compose up -d --wait --wait-timeout 90 postgres redis || fail "PostgreSQL/Redis gagal mencapai status healthy. Periksa: docker compose ps"

log "Memverifikasi koneksi PostgreSQL dan Redis"
ready=0
for attempt in $(seq 1 30); do
  if docker compose exec -T postgres pg_isready -U rigelhq >/dev/null 2>&1 \
    && docker compose exec -T redis redis-cli ping 2>/dev/null | grep -q PONG; then
    ready=1
    break
  fi
  sleep 2
done
(( ready == 1 )) || fail "PostgreSQL/Redis belum dapat diakses dari container. Periksa: docker compose ps"

log "Memvalidasi Prisma dan menerapkan migrasi"
pnpm --filter @aicomp/orchestrator exec prisma validate
pnpm db:generate
pnpm db:migrate

DEV_PID=""
WORKER_PID=""

terminate_tree() {
  local parent="$1"
  local child
  if command -v pgrep >/dev/null 2>&1; then
    while IFS= read -r child; do
      [[ -n "$child" ]] && terminate_tree "$child"
    done < <(pgrep -P "$parent" 2>/dev/null || true)
  fi
  kill -TERM "$parent" 2>/dev/null || true
}

cleanup() {
  local exit_code=$?
  trap - EXIT INT TERM
  log "Menghentikan proses development..."
  if [[ -n "$DEV_PID" ]]; then
    terminate_tree "$DEV_PID"
    wait "$DEV_PID" 2>/dev/null || true
  fi
  if [[ -n "$WORKER_PID" ]]; then
    terminate_tree "$WORKER_PID"
    wait "$WORKER_PID" 2>/dev/null || true
  fi
  rm -f .aicomp-dev.pid .aicomp-worker.pid
  exit "$exit_code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ "$ROOT_WORKER_ENABLED" == "false" ]]; then
  log "Mode worker eksternal dipilih; menyalakan worker terpisah."
  pnpm --filter @aicomp/orchestrator dev:worker > .aicomp-worker.log 2>&1 &
  WORKER_PID=$!
  printf '%s\n' "$WORKER_PID" > .aicomp-worker.pid
fi

log "Menjalankan Orchestrator dan dashboard melalui workspace pnpm."
pnpm dev &
DEV_PID=$!
printf '%s\n' "$DEV_PID" > .aicomp-dev.pid

log "Menunggu Orchestrator, dashboard, dan worker siap (batas 120 detik)."
orchestrator_ready=0
dashboard_ready=0
worker_ready=0
for attempt in $(seq 1 60); do
  kill -0 "$DEV_PID" 2>/dev/null || fail "Proses pnpm dev berhenti sebelum layanan siap. Periksa log di atas."
  if [[ "$orchestrator_ready" -eq 0 ]] && curl --fail --silent --show-error --max-time 2 http://127.0.0.1:${ORCHESTRATOR_PORT}/health -o .aicomp-health.json 2>/dev/null; then
    if node -e 'const h=require("./.aicomp-health.json"); process.exit(h.status==="ok" ? 0 : 1)' 2>/dev/null; then
      orchestrator_ready=1
      log "Orchestrator health check berhasil."
    fi
  fi
  if [[ "$dashboard_ready" -eq 0 ]] && curl --fail --silent --max-time 2 http://127.0.0.1:3000/ -o /dev/null; then
    dashboard_ready=1
    log "Dashboard HTTP check berhasil."
  fi
  if [[ "$ROOT_WORKER_ENABLED" == "true" ]]; then
    if [[ "$worker_ready" -eq 0 ]] && node -e 'const h=require("./.aicomp-health.json"); process.exit(h.backgroundWorker==="embedded" && h.backgroundWorkerReady===true ? 0 : 1)' 2>/dev/null; then
      worker_ready=1
      log "Worker embedded berhasil melakukan polling database."
    fi
  elif [[ "$worker_ready" -eq 0 ]]; then
    kill -0 "$WORKER_PID" 2>/dev/null || fail "Worker terpisah berhenti saat startup. Periksa .aicomp-worker.log."
    if grep -q 'Background task worker ready:' .aicomp-worker.log 2>/dev/null; then
      worker_ready=1
      log "Worker terpisah berhasil melakukan polling database."
    fi
  fi
  if [[ "$orchestrator_ready" -eq 1 && "$dashboard_ready" -eq 1 && "$worker_ready" -eq 1 ]]; then
    break
  fi
  sleep 2
done

if [[ "$orchestrator_ready" -ne 1 || "$dashboard_ready" -ne 1 || "$worker_ready" -ne 1 ]]; then
  fail "Startup tidak lengkap: orchestrator=$orchestrator_ready dashboard=$dashboard_ready worker=$worker_ready. Periksa log layanan."
fi

rm -f .aicomp-health.json
log "SEMUA KOMPONEN WAJIB SIAP."
log "Dashboard: http://localhost:3000 | Orchestrator: http://localhost:4000"
log "Gunakan bash stop.sh untuk menghentikan proses aplikasi dan layanan Docker."
if [[ -n "$WORKER_PID" ]]; then
  # Exit if either long-running process exits unexpectedly.
  wait -n "$DEV_PID" "$WORKER_PID"
else
  wait "$DEV_PID"
fi
