import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Input {
  key: string;
  port: number;
  exe: string;
  appDir: string;
  platform: NodeJS.Platform;
}
// The desktop app's own file (a CommonJS project with its own tsconfig), loaded at run time so this
// project's typecheck does not compile it; the desktop typecheck covers it.
const desktopModule = '../desktop/src/main/agent-instructions.ts';
const { fillAgentInstructions } = (await import(desktopModule)) as { fillAgentInstructions: (template: string, input: Input) => string };

const root = join(import.meta.dirname, '..');
const template = readFileSync(join(root, 'docs', 'agent-instructions.md'), 'utf8');
const key = 'a'.repeat(64);

function fill(platform: NodeJS.Platform, exe: string, appDir: string): string {
  return fillAgentInstructions(template, { key, port: 4100, exe, appDir, platform });
}

describe('Copy agent instructions', () => {
  const windows = fill('win32', 'C:\\Users\\me\\AppData\\Local\\Programs\\Job Gateway\\Job Gateway.exe', 'C:\\Users\\me\\AppData\\Local\\Programs\\Job Gateway\\resources\\app\\app');
  const mac = fill('darwin', '/Applications/Job Gateway.app/Contents/MacOS/Job Gateway', '/Applications/Job Gateway.app/Contents/Resources/app/app');

  it('names every tool the MCP server offers', () => {
    const server = readFileSync(join(root, 'src', 'mcp', 'server.ts'), 'utf8');
    const tools = [...server.matchAll(/registerTool\(\s*'([a-z_]+)'/g)].map((match) => match[1] ?? '');
    expect(tools.length).toBeGreaterThan(10);
    for (const tool of tools) expect(template).toContain(`\`${tool}\``);
  });

  it('fills every placeholder, with the address, the key and a working MCP config', () => {
    for (const text of [windows, mac]) {
      expect(text).not.toMatch(/\{\{[A-Z_]+\}\}/);
      expect(text).toContain('http://127.0.0.1:4100');
      expect(text).toContain(key);
      const json = /```json\n([\s\S]*?)\n```/.exec(text)?.[1] ?? '';
      const config = JSON.parse(json) as { mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }> };
      const server = config.mcpServers['job-gateway'];
      expect(server?.env).toEqual({ ELECTRON_RUN_AS_NODE: '1', AGENT_API_KEY: key, PORT: '4100' });
      expect(server?.args[0]).toMatch(/dist[\\/]mcp[\\/]server\.js$/);
      expect(text).toMatch(/agent-watcher\.js" --until-work/);
    }
  });

  it('gives a PowerShell and a bash watcher on Windows, and bash on a Mac', () => {
    expect(windows).toContain('```powershell');
    // PowerShell does not wait for the app's windowed exe unless its output is piped.
    expect(windows).toContain('--until-work | Write-Output; Remove-Item Env:ELECTRON_RUN_AS_NODE');
    expect(windows).toContain('"C:/Users/me/AppData/Local/Programs/Job Gateway/Job Gateway.exe"');
    expect(mac).not.toContain('```powershell');
    expect(mac).toContain('"/Applications/Job Gateway.app/Contents/MacOS/Job Gateway"');
  });

  it('never points the agent at the project folder', () => {
    expect(template).not.toMatch(/npm run|\.env\b|project folder|setup-guide\.md/);
  });
});
