/**
 * Writes CONTENT.md from the content tables (Lane F tool; never imported by the game).
 * Run from the repo root: node tools/run-ts.mjs src/content/writeDoc.ts
 * Node-only APIs are reached through a runtime import so the browser typecheck needs no Node types.
 */
import { buildContentMarkdown, contentCounts } from './doc';

interface NodeFs {
  writeFileSync(path: string, data: string, encoding: string): void;
}
interface NodeProcess {
  cwd(): string;
}

export async function main(): Promise<boolean> {
  const spec = 'node:' + 'fs';
  const fs = (await import(/* @vite-ignore */ spec)) as NodeFs;
  const proc = (globalThis as unknown as { process: NodeProcess }).process;
  const file = proc.cwd().replace(/\\/g, '/') + '/CONTENT.md';
  const md = buildContentMarkdown();
  fs.writeFileSync(file, md, 'utf8');
  const c = contentCounts();
  console.log(`CONTENT.md written: ${md.length} chars, ${c.inspectorTotal} Inspector lines.`);
  return true;
}
