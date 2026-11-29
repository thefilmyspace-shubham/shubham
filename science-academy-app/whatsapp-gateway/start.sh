#!/bin/sh
# Science Academy WhatsApp gateway (Linux / Mac). Keeps running; restarts if it stops.
cd "$(dirname "$0")"
[ -d node_modules ] || npm install --no-audit --no-fund
while true; do
  node index.mjs
  echo "Stopped. Starting again in 10 seconds..."
  sleep 10
done
