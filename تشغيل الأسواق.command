#!/bin/zsh
set -e
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ ! -f site/index.html ]]; then
  node build.mjs
fi
python3 serve.py
