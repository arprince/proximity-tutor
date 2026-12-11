#!/usr/bin/env bash
# Installs Proximity Tutor on macOS or Linux. Run it from this folder:  ./install.sh
#
#   1. Finds Node.js 24 or newer. Without it, offers to download a private copy into .node/ here,
#      from nodejs.org and checked against its published SHA-256, so nothing needs admin rights.
#   2. Installs the packages and builds the page, unless the built page is already current.
#   3. Lists the AI tools it finds (Claude Code, opencode, Codex). The tutor needs one.
#   If any step can't finish and Docker is installed, it offers to build a Docker image instead.
#
# Then start the tutor with ./start.sh.
#
# Options:  --yes     answer yes to every question (for scripts)
#           --docker  skip the direct install and build the Docker image

set -euo pipefail
cd "$(dirname "$0")"

MIN_NODE=24
NODE_RELEASES="https://nodejs.org/dist/latest-v24.x"
PRIVATE_NODE="$PWD/.node"
DOWNLOAD="$PWD/.node-download"
IMAGE=proximity-tutor

ASSUME_YES=0
USE_DOCKER=0
for arg in "$@"; do
  case "$arg" in
    -y | --yes) ASSUME_YES=1 ;;
    --docker) USE_DOCKER=1 ;;
    -h | --help) sed -n '2,14p' "$(basename "$0")" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (see ./install.sh --help)" >&2; exit 2 ;;
  esac
done

step() { printf '\n==> %s\n' "$*"; }

# Asks a yes-or-no question; yes is the default. Without a terminal, only --yes says yes.
confirm() {
  [ "$ASSUME_YES" = 1 ] && return 0
  [ -t 0 ] || return 1
  local answer
  read -r -p "$1 [Y/n] " answer
  case "$answer" in "" | [Yy]*) return 0 ;; *) return 1 ;; esac
}

docker_ready() { command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; }

install_docker() {
  docker_ready || { echo "Install stopped: Docker isn't installed or isn't running. Start Docker, then run ./install.sh --docker again." >&2; exit 1; }
  step "Building the Docker image (a few minutes the first time)"
  docker build -t "$IMAGE" . || { echo "Install stopped: the Docker image didn't build. Run ./install.sh --docker again." >&2; exit 1; }
  step "Installed in Docker"
  cat <<'DONE'
Start Proximity Tutor with ./start.sh. It runs in Docker and opens http://localhost:4747 in your browser.
opencode's free models work right away. To use Claude Code or Codex, log in inside Docker once:
  ./start.sh --login claude
  ./start.sh --login codex
DONE
  exit 0
}

# The direct install can't go on: says why, then offers Docker when it's there.
fail() {
  printf '\nInstall stopped: %s\n' "$*" >&2
  if docker_ready && confirm "Docker is installed. Run Proximity Tutor in Docker instead?"; then install_docker; fi
  exit 1
}

# The major version of the Node.js at $1, or 0 if it doesn't run.
node_major() {
  local version
  version=$("$1" --version 2>/dev/null) || { echo 0; return; }
  version=${version#v}
  echo "${version%%.*}"
}

# Uses a new enough Node.js on PATH, else the private copy from an earlier install.
find_node() {
  if command -v node >/dev/null 2>&1 && [ "$(node_major node)" -ge "$MIN_NODE" ]; then return 0; fi
  if [ -x "$PRIVATE_NODE/bin/node" ] && [ "$(node_major "$PRIVATE_NODE/bin/node")" -ge "$MIN_NODE" ]; then
    export PATH="$PRIVATE_NODE/bin:$PATH"
    return 0
  fi
  return 1
}

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 2 -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1"
  else
    fail "Downloading Node.js needs curl or wget. Install one of them, or install Node.js $MIN_NODE or newer from https://nodejs.org, then run ./install.sh again."
  fi
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

# Sets PLATFORM to nodejs.org's name for this system, such as linux-x64 or darwin-arm64.
find_platform() {
  local os arch
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) fail "This installer is for macOS and Linux. On Windows, double-click install.cmd." ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *) fail "nodejs.org has no Node.js build for this processor ($(uname -m)). Install Node.js $MIN_NODE or newer yourself, then run ./install.sh again." ;;
  esac
  # A Terminal running under Rosetta reports x86_64 on Apple silicon.
  if [ "$os" = darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then arch=arm64; fi
  # nodejs.org builds need glibc, so Alpine and other musl systems need their own package.
  case "$(ldd --version 2>&1 || true)" in
    *musl*) fail "This Linux uses musl, which nodejs.org doesn't build for. Install Node.js $MIN_NODE or newer with your package manager, then run ./install.sh again." ;;
  esac
  PLATFORM="$os-$arch"
}

download_node() {
  local line sum name
  find_platform
  rm -rf "$DOWNLOAD"
  mkdir -p "$DOWNLOAD/node"
  trap 'rm -rf "$DOWNLOAD"' EXIT
  fetch "$NODE_RELEASES/SHASUMS256.txt" "$DOWNLOAD/SHASUMS256.txt" || fail "Couldn't reach nodejs.org. Check your internet connection, then run ./install.sh again."
  line=$(grep " node-v[0-9.]*-$PLATFORM\.tar\.gz\$" "$DOWNLOAD/SHASUMS256.txt" | head -n 1 || true)
  [ -n "$line" ] || fail "nodejs.org has no Node.js $MIN_NODE build for $PLATFORM."
  sum=${line%% *}
  name=${line##* }
  echo "Downloading $name"
  fetch "$NODE_RELEASES/$name" "$DOWNLOAD/$name" || fail "The Node.js download didn't finish. Run ./install.sh again."
  [ "$(sha256 "$DOWNLOAD/$name")" = "$sum" ] || fail "The Node.js download didn't match its published checksum. Run ./install.sh again."
  tar -xzf "$DOWNLOAD/$name" -C "$DOWNLOAD/node" --strip-components 1 || fail "Couldn't unpack $name. Run ./install.sh again."
  rm -rf "$PRIVATE_NODE"
  mv "$DOWNLOAD/node" "$PRIVATE_NODE"
  export PATH="$PRIVATE_NODE/bin:$PATH"
}

# The built page is current when nothing it's built from changed after it.
page_current() {
  [ -f dist/index.html ] || return 1
  [ -z "$(find web package.json package-lock.json vite.config.ts -newer dist/index.html -not -path '*/node_modules/*' 2>/dev/null | head -n 1)" ]
}

[ "$USE_DOCKER" = 1 ] && install_docker

step "Checking for Node.js $MIN_NODE or newer"
if ! find_node; then
  if command -v node >/dev/null 2>&1; then
    echo "Node.js $(node --version) is installed, but Proximity Tutor needs $MIN_NODE or newer."
  else
    echo "Node.js isn't installed."
  fi
  confirm "Download Node.js $MIN_NODE from nodejs.org into this folder? It's about 50 MB, used only by Proximity Tutor, and needs no admin rights." ||
    fail "Proximity Tutor needs Node.js $MIN_NODE or newer. Run ./install.sh again to download it (add --yes when there's no terminal), or install it from https://nodejs.org."
  download_node
fi
echo "Using Node.js $(node --version) at $(command -v node)"

step "Building the page"
if page_current; then
  echo "The page is already built."
else
  npm ci --include=dev --no-audit --no-fund --no-update-notifier || fail "npm couldn't install the packages. Check your internet connection, then run ./install.sh again."
  npm run build || fail "The page didn't build. Run ./install.sh again, and if it fails the same way, send the error above to the course staff."
fi

step "Looking for an AI tool"
found=0
for tool in claude opencode codex; do
  command -v "$tool" >/dev/null 2>&1 || continue
  case "$tool" in claude) label="Claude Code" ;; opencode) label=opencode ;; codex) label=Codex ;; esac
  echo "Found $label: $("$tool" --version 2>/dev/null | head -n 1 || true)"
  found=1
done
if [ "$found" = 1 ]; then
  echo "Claude Code and Codex must be logged in; opencode's free models need no account."
else
  cat <<'TOOLS'
No AI tool found. The tutor runs on one you already use. Install one, then start the tutor:
  opencode (free models, no account):  curl -fsSL https://opencode.ai/install | bash
  Claude Code (Claude subscription):    curl -fsSL https://claude.ai/install.sh | bash   then run: claude
  Codex (ChatGPT plan):                 npm install -g @openai/codex                     then run: codex login
TOOLS
fi

step "Installed"
echo "Start Proximity Tutor with ./start.sh. It opens http://localhost:4747 in your browser."
echo "Your work is saved in ${PROXIMITY_TUTOR_HOME:-$HOME/.proximity-tutor}."
