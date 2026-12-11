import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * The agent guides in docs/. Both src/lib and dist/lib sit two levels below the project root, so the
 * same paths work from tsx and from the build. Read on each call, so an edited guide is served
 * without a restart.
 */
const DOCS = join(import.meta.dirname, '..', '..', 'docs');

/** docs/agent-guide.md: connecting, the daily work, every tool and endpoint, events and rules. */
export const AGENT_GUIDE_PATH = join(DOCS, 'agent-guide.md');

/** docs/setup-guide.md: installing and setting up the gateway on a new computer, with the owner. */
export const SETUP_GUIDE_PATH = join(DOCS, 'setup-guide.md');

export function readAgentGuide(): Promise<string> {
  return readFile(AGENT_GUIDE_PATH, 'utf8');
}

export function readSetupGuide(): Promise<string> {
  return readFile(SETUP_GUIDE_PATH, 'utf8');
}
