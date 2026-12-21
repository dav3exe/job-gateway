import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { noticeDraftsLater } from '@/lib/after-response';
import { ApiError } from '@/lib/api-error';
import { fail, readJson, requireAgent } from '@/lib/api-response';
import { createAgentServer } from '@/services/agent-mcp.service';

/** A save_draft call (alone or in a batch): the owner may have a draft to hear about. */
function savesDraft(body: unknown): boolean {
  const calls: unknown[] = Array.isArray(body) ? body : [body];
  return calls.some((call) => {
    const message = call as { method?: unknown; params?: { name?: unknown } } | null;
    return message?.method === 'tools/call' && message.params?.name === 'save_draft';
  });
}

/**
 * The MCP server for agents with no gateway. Nothing is kept between calls: each request proves its key, and gets a
 * server that can only reach that key's account.
 */
export async function POST(request: Request) {
  try {
    // Agents send no Origin. A browser always does, and no web page but ours has any business here (MCP specification).
    // The Host header, because behind a server's own address request.url can name another host than the one called.
    const origin = request.headers.get('origin');
    const host = request.headers.get('host') ?? new URL(request.url).host;
    if (origin !== null && origin !== `https://${host}` && origin !== `http://${host}`) throw new ApiError(403, 'FORBIDDEN', 'This address is for AI agents.');
    const { agent, db, mayWork, approvedAfter } = await requireAgent(request.headers.get('authorization') ?? '');
    const parsedBody = await readJson(request);
    // Links the tools give (the screenshot upload) point back at the address the agent called.
    const server = createAgentServer(db, agent, { mayWork, approvedAfter, origin: `${new URL(request.url).protocol}//${host}` });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    const response = await transport.handleRequest(request, { parsedBody });
    if (savesDraft(parsedBody)) noticeDraftsLater(agent.userId, { settle: true });
    return response;
  } catch (error) {
    return fail(error, 'An agent call');
  }
}
