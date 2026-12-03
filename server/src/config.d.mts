/** Types for config.mjs (the repo's tsconfig has no Node types; tests import these). */
export const CRAZYGAMES_JWKS_URL: string;
export const DEFAULT_ORIGINS: string[];
export interface ServerConfig {
  port: number;
  host: string;
  dataDir: string;
  dbFile: string;
  origins: string[];
  gameId: string;
  jwksUrl: string;
  jwksFile: string;
  trustProxy: number;
  board: boolean;
  sharedFields: boolean;
  retainWeeks: number;
  boardRows: number;
  maxDepth: number;
  maxRebirths: number;
  recordRateMps: number;
  recordSlackM: number;
  rebirthEveryS: number;
  roomSize: number;
  memberTimeoutS: number;
  tickMs: number;
  fieldRateMps: number;
  fieldSlackM: number;
  maxField: number;
  bodyLimit: number;
}
export function loadConfig(env?: Record<string, string | undefined>): ServerConfig;
