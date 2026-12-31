#!/bin/sh
# Runs one of the Linux or Mac files: finds this folder's private Node (Setup downloads it) and starts cli.cjs.
# Everything else is in cli.cjs and lib/, in JavaScript. The Windows version of this file is run.ps1.
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1
root=$(CDPATH= cd -- "$here/../.." && pwd) || exit 1
tools="$root/.tsps/tools"

finish() {
  # Windows that were opened by a click close by themselves, so leave the result on screen.
  if [ -n "$TSPS_WAIT" ] && [ -t 0 ] && { [ "$1" -ne 0 ] || { [ "$command" != play ] && [ "$command" != world-settings ]; }; }; then
    printf '\nPress Enter to close this window '
    read -r _
  fi
  exit "$1"
}
stop() { printf '\n%s\n' "$1"; finish 1; }

command=$1
case "$(uname -s)" in Linux) system=linux ;; Darwin) system=darwin ;; *) stop "TSPS runs on Windows, Linux and Mac." ;; esac
case "$(uname -m)" in x86_64|amd64) cpu=x64 ;; arm64|aarch64) cpu=arm64 ;; *) stop "TSPS needs a 64-bit Intel, AMD or ARM processor." ;; esac
# An Intel shell on an Apple Silicon Mac says x86_64.
if [ "$system" = darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then cpu=arm64; fi

# tools.json keeps each download on a line of its own, so sed can read it.
section=$(sed -n '/^  "node": {/,/^  }/p' "$here/tools.json")
entry=$(printf '%s\n' "$section" | grep "\"$system-$cpu\"")
field() { printf '%s\n' "$entry" | sed -n "s/.*\"$1\": \"\([^\"]*\)\".*/\1/p"; }
version=$(printf '%s\n' "$section" | sed -n 's/.*"version": "\([^"]*\)".*/\1/p')
node="$tools/node-$version/$(field exe)"

if [ ! -x "$node" ]; then
  if [ "$command" != setup ]; then
    # An older private Node still runs everything until Setup or Update fetches the new one.
    node=
    for old in "$tools"/node-*/bin/node; do [ -x "$old" ] && node=$old; done
    [ -n "$node" ] || stop "TSPS is not set up yet. Run Setup first."
  else
    printf 'Getting Node, which runs the game...\n'
    mkdir -p "$tools" || stop "This folder can't be written to. Move tsps to a folder of your own."
    partial="$tools/node.partial"
    rm -rf "$tools/node.unpacking"
    if command -v curl >/dev/null 2>&1; then curl -fL --progress-bar --connect-timeout 30 --speed-limit 1 --speed-time 60 -o "$partial" "$(field url)"
    elif command -v wget >/dev/null 2>&1; then wget -q --timeout=60 -O "$partial" "$(field url)"
    else stop "Setup needs curl. Install it with your package manager, then run Setup again."; fi || stop "Node could not be downloaded. Check your internet connection, then run Setup again."
    if command -v sha256sum >/dev/null 2>&1; then sum=$(sha256sum < "$partial"); else sum=$(shasum -a 256 < "$partial"); fi
    if [ "${sum%% *}" != "$(field sha256)" ]; then
      rm -f "$partial"
      stop "The Node download did not match what was expected, so it was deleted. If you are on public Wi-Fi, sign in to it in your browser, then run Setup again."
    fi
    mkdir "$tools/node.unpacking" && tar -xzf "$partial" -C "$tools/node.unpacking" && mv "$tools/node.unpacking/$(field folder)" "$tools/node-$version" \
      || stop "Node could not be unpacked. Check that the disk is not full, then run Setup again."
    rm -rf "$partial" "$tools/node.unpacking"
  fi
fi
"$node" --version >/dev/null 2>&1 || stop "This version of $([ "$system" = darwin ] && echo macOS || echo Linux) is too old, or too different, for the game's Node $version. Update it, then run Setup again."

"$node" "$here/cli.cjs" "$@"
finish $?
