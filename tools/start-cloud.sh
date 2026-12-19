#!/bin/sh
set -eu
: "${WEB_ORIGIN:?Set the Vercel dashboard origin}"

# Keep the numerical libraries within the container's CPU and memory budget.
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
export ML_PORT="${ML_PORT:-5055}"
export ML_URL="http://127.0.0.1:${ML_PORT}"

# Run Express as the main process. Its planner handles a warming forecast service.
exec node --input-type=module <<'JS'
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { start } from './api/server.js';

const server = await start();
if (!server.listening) await once(server, 'listening');

let worker;
let restartTimer;
let backoff = 5000;

async function reportReadiness(child) {
  const started = Date.now();
  let warned = false;
  while (worker === child) {
    try {
      const response = await fetch(process.env.ML_URL + '/health', {
        signal: AbortSignal.timeout(2000),
      });
      const health = await response.json();
      if (worker === child && response.ok && health.ok === true) {
        backoff = 5000;
        console.log('Forecast service ready.');
        return;
      }
    } catch {
      // Flask can still be importing scikit-learn when the first checks run.
