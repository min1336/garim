#!/usr/bin/env bash
# Build the TEE contract to a WASM component.
#
# The host needs a linker for build scripts. If `cc` is missing (a bare
# container), set GARIM_CC to any C driver that can link — `zig cc` works.
set -euo pipefail

cd "$(dirname "$0")/.."

export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
if ! command -v cargo >/dev/null 2>&1; then
  echo "cargo not found — install Rust: https://rustup.rs" >&2
  exit 1
fi

if command -v cc >/dev/null 2>&1; then
  :
elif [ -n "${GARIM_CC:-}" ]; then
  export CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER="$GARIM_CC"
else
  echo "warning: no cc found; set GARIM_CC to a linker driver (e.g. 'zig cc')" >&2
fi

cd tee/contract
cargo test
cargo build --release --target wasm32-wasip2

ls -lh target/wasm32-wasip2/release/garim_contract.wasm
echo "ok"
