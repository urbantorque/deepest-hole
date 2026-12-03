/** Types for app.mjs (the repo's tsconfig has no Node types; tests import these). */
import type { ServerConfig } from './config.mjs';

export interface VerifiedUser {
  userId: string;
  username: string | null;
  gameId: string;
}
export type VerifyResult = { ok: true; user: VerifiedUser } | { ok: false; reason: string };

export interface AppDeps {
  now?: () => number;
  fetch?: typeof fetch;
  jwks?: { keys: unknown[] };
  log?: (msg: string) => void;
  verifier?: { verify(token: string): Promise<VerifyResult> };
}

export interface WorldApp {
  readonly rooms: {
    sweep(): void;
    stats(): { joins: number; clamps: number; expired: number; rooms: number; players: number };
    roomSize(roomId: string): number;
  };
  readonly board: { prune(nowMs: number, keepWeeks: number): number } | null;
  readonly verifier: { verify(token: string): Promise<VerifyResult>; stats(): { ok: number; failed: number; fetches: number; keys: number } };
  housekeeping(): void;
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

export function createApp(cfg: ServerConfig, deps?: AppDeps): WorldApp;
