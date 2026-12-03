/** Types for helpers.mjs (the repo's tsconfig has no Node types; tests import these). */
export interface TestJwk {
  kty: 'RSA';
  n: string;
  e: string;
  kid: string;
  alg: 'RS256';
  use: 'sig';
}
export interface TestKeys {
  privateKey: unknown;
  jwk: TestJwk;
}
export function makeKeys(kid?: string): TestKeys;
export function signToken(keys: TestKeys, payload: Record<string, unknown>, header?: Record<string, unknown>): string;
export function unsignedToken(payload: Record<string, unknown>): string;
export interface JwksServer {
  url: string;
  hits(): number;
  set(doc: { keys: unknown[] }): void;
  close(): Promise<void>;
}
export function startJwksServer(doc: { keys: unknown[] }): Promise<JwksServer>;
export interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  json: any;
  text: string;
}
export function request(
  base: string,
  method: string,
  path: string,
  opts?: { body?: unknown; headers?: Record<string, string> },
): Promise<RawResponse>;
