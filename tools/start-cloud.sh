#!/bin/sh
set -eu
: "${WEB_ORIGIN:?Set the Vercel dashboard origin}"
python ml/app.py &
forecast_pid=$!
api_pid=
stop() {
  if [ -n "$api_pid" ]; then kill "$api_pid" 2>/dev/null || true; fi
  kill "$forecast_pid" 2>/dev/null || true
}
trap stop EXIT
trap 'exit 0' TERM INT
node --input-type=module <<'JS'
import { setTimeout as delay } from 'node:timers/promises';

let ready = false;
for (let attempt = 0; attempt < 40 && !ready; attempt++) {
  ready = await fetch(process.env.ML_URL + '/health', {
    signal: AbortSignal.timeout(1000),
  }).then(response => response.ok, () => false);
  if (!ready) await delay(250);
}
if (!ready) {
  console.error('Forecast service did not start.');
  process.exitCode = 1;
}
JS
node api/main.js &
api_pid=$!
wait "$api_pid"
