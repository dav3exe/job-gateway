import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * The agent guide, docs/agent-guide.md. Both src/lib and dist/lib sit two levels below the
 * project root, so the same path works from tsx and from the build. Read on each call, so an
 * edited guide is served without a restart.
 */
export const AGENT_GUIDE_PATH = join(import.meta.dirname, '..', '..', 'docs', 'agent-guide.md');

export function readAgentGuide(): Promise<string> {
  return readFile(AGENT_GUIDE_PATH, 'utf8');
}
