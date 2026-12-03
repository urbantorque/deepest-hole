#!/usr/bin/env node
/**
 * Deepest Hole World server entry: `node server.mjs` (Node 22.13+; Node 24 recommended).
 * Configuration is environment variables only (see DEPLOY.md). Stops cleanly on SIGTERM/SIGINT.
 */
import { createApp } from './src/app.mjs';
import { loadConfig } from './src/config.mjs';

const cfg = loadConfig(process.env);
const app = createApp(cfg);

if (!cfg.gameId) console.warn('[server] CG_GAME_ID is not set: every CrazyGames token is refused (players count as guests).');
if (cfg.jwksFile) console.warn(`[server] using the local JWKS file ${cfg.jwksFile} (local tests only).`);

const port = await app.listen(cfg.port, cfg.host);
console.log(
  `[server] listening on http://${cfg.host}:${port}  board=${cfg.board ? 'on' : 'off'}  sharedFields=${cfg.sharedFields ? 'on' : 'off'}  ` +
    `roomSize=${cfg.roomSize}  origins=${cfg.origins.join(',')}`,
);
// Warm the CrazyGames key cache (failures are retried on the first token).
app.verifier.preload();

let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`[server] ${signal}: closing`);
  const force = setTimeout(() => process.exit(0), 5000);
  force.unref();
  app.close().then(() => process.exit(0));
}
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));
