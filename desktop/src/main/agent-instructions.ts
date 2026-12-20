import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface AgentInstructionsInput {
  /** The agent key (never the owner key). */
  key: string;
  port: number;
  /** This app's executable: it runs the bundled MCP server and watcher on its own Node (ELECTRON_RUN_AS_NODE). */
  exe: string;
  /** The bundled gateway: dist/ and docs/. */
  appDir: string;
  platform: NodeJS.Platform;
}

/**
 * The text "Copy agent instructions" puts on the clipboard: docs/agent-instructions.md with this
 * computer's address, key and paths filled in, so the owner can paste it into any agent that runs here.
 */
export async function agentInstructions(input: AgentInstructionsInput): Promise<string> {
  const template = await readFile(join(input.appDir, 'docs', 'agent-instructions.md'), 'utf8');
  return fillAgentInstructions(template, input);
}

export function fillAgentInstructions(template: string, { key, port, exe, appDir, platform }: AgentInstructionsInput): string {
  const base = `http://127.0.0.1:${String(port)}`;
  const server = join(appDir, 'dist', 'mcp', 'server.js');
  const watcher = join(appDir, 'dist', 'agent-watcher.js');
  const env = { ELECTRON_RUN_AS_NODE: '1', AGENT_API_KEY: key, PORT: String(port) };
  const mcp = JSON.stringify({ mcpServers: { 'job-gateway': { command: exe, args: [server], env } } }, null, 2);
  const envFlags = Object.entries(env)
    .map(([name, value]) => `--env ${name}=${value}`)
    .join(' ');
  const clientExample = `For example, in Claude Code: \`claude mcp add --scope user job-gateway ${envFlags} -- "${exe}" "${server}"\``;

  const posix = (path: string) => (platform === 'win32' ? path.replaceAll('\\', '/') : path);
  const shellLine = `ELECTRON_RUN_AS_NODE=1 AGENT_API_KEY=${key} PORT=${String(port)} "${posix(exe)}" "${posix(watcher)}" --until-work`;
  const watch =
    platform === 'win32'
      ? [
          'In bash (for example Git Bash):',
          '',
          '```bash',
          shellLine,
          '```',
          '',
          'In PowerShell:',
          '',
          '```powershell',
          // The app's exe is a windowed program, which PowerShell does not wait for: piping its output makes it
          // wait (and pass the lines on). The settings are cleared after, so other apps started from this shell
          // (VS Code, for one) do not run as Node.
          `$env:ELECTRON_RUN_AS_NODE = '1'; $env:AGENT_API_KEY = '${key}'; $env:PORT = '${String(port)}'; & "${exe}" "${watcher}" --until-work | Write-Output; Remove-Item Env:ELECTRON_RUN_AS_NODE, Env:AGENT_API_KEY, Env:PORT`,
          '```',
        ].join('\n')
      : ['```bash', shellLine, '```'].join('\n');

  const values: Record<string, string> = { BASE: base, KEY: key, MCP_JSON: mcp, CLIENT_EXAMPLE: clientExample, WATCH: watch };
  // A Windows checkout can give the template CRLF line ends; the filled-in parts use LF, so use LF throughout.
  return template.replace(/\r\n/g, '\n').replace(/\{\{([A-Z_]+)\}\}/g, (match, name: string) => values[name] ?? match);
}
