#!/usr/bin/env bash
# Starts Proximity Tutor and opens it in your browser. Run ./install.sh once first.
# It runs directly when Node.js 24 and the built page are here, and in Docker otherwise.
#
#   ./start.sh                  start the tutor
#   ./start.sh --port 5000      start it on another port
#   ./start.sh --docker         start it in Docker even if it could run directly
#   ./start.sh --login claude   log in to Claude Code inside Docker (or: codex)

set -euo pipefail
cd "$(dirname "$0")"

IMAGE=proximity-tutor
VOLUME=proximity-tutor-home
CONTAINER=proximity-tutor

PORT=4747
USE_DOCKER=0
LOGIN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT=${2:?--port needs a number}; shift ;;
    --docker) USE_DOCKER=1 ;;
    --login) LOGIN=${2:?--login needs claude or codex}; shift ;;
    -h | --help) sed -n '2,9p' "$(basename "$0")" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (see ./start.sh --help)" >&2; exit 2 ;;
  esac
  shift
done

node_major() {
  local version
  version=$("$1" --version 2>/dev/null) || { echo 0; return; }
  version=${version#v}
  echo "${version%%.*}"
}

# A new enough Node.js on PATH, else the private copy install.sh downloaded.
direct_ready() {
  [ -f dist/index.html ] || return 1
  if command -v node >/dev/null 2>&1 && [ "$(node_major node)" -ge 24 ]; then return 0; fi
  [ -x .node/bin/node ] || return 1
  export PATH="$PWD/.node/bin:$PATH"
}

docker_ready() { command -v docker >/dev/null 2>&1 && docker image inspect "$IMAGE" >/dev/null 2>&1; }

open_browser() {
  case "$(uname -s)" in
    Darwin) open "$1" ;;
    *) command -v xdg-open >/dev/null 2>&1 && xdg-open "$1" ;;
  esac >/dev/null 2>&1 || true
}

# A terminal for Docker only when there is one, so Ctrl+C reaches the tutor.
tty_flags() { if [ -t 0 ] && [ -t 1 ]; then echo "-it"; else echo "-i"; fi; }

if [ -n "$LOGIN" ]; then
  docker_ready || { echo "There's no Docker image yet. Run ./install.sh --docker first." >&2; exit 1; }
  case "$LOGIN" in
    claude) exec docker run --rm -it -v "$VOLUME:/home/ubuntu" "$IMAGE" claude ;;
    codex) exec docker run --rm -it -v "$VOLUME:/home/ubuntu" "$IMAGE" codex login --device-auth ;;
    *) echo "Log in to claude or codex. opencode's free models need no login." >&2; exit 2 ;;
  esac
fi

if [ "$USE_DOCKER" = 0 ] && direct_ready; then
  # The same command as npm start.
  exec node --disable-warning=ExperimentalWarning src/server.ts --open --port "$PORT"
fi

docker_ready || { echo "Proximity Tutor isn't installed yet. Run ./install.sh first." >&2; exit 1; }
URL="http://localhost:$PORT"
# A container left over from a closed window would hold the name and the port.
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
# Opens the browser once the server says it's up.
(
  for _ in $(seq 1 120); do
    if docker logs "$CONTAINER" 2>&1 | grep -q "is running"; then open_browser "$URL"; exit 0; fi
    sleep 0.5
  done
) &
echo "Starting Proximity Tutor in Docker at $URL. Press Ctrl+C to stop."
# Published on this computer's 127.0.0.1 only, like the direct install.
exec docker run --rm --init $(tty_flags) --name "$CONTAINER" -p "127.0.0.1:$PORT:4747" -v "$VOLUME:/home/ubuntu" "$IMAGE"
