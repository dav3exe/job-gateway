import { z } from 'zod';
import { accountSchema, copyChangesSchema, savedGatewaySchema, type AccountDto, type CopyChanges, type SavedGatewayDto } from '@/schemas/account.schema';
import { agentKeySchema, newAgentKeySchema, type AgentKeyInfo } from '@/schemas/agent-key.schema';
import { notificationSettingsSchema, type NotificationSettings, type NotificationSettingsBody } from '@/schemas/notifications.schema';
import { mySuggestionSchema, type MySuggestion, type SuggestionInput } from '@/schemas/skill-suggestion.schema';
import { createGatewayApi, dataFrom, errorFrom, GatewayError, type GatewayApi } from './gateway-core';
import { copyOnboarding, hostedOnboarding } from './hosted-setup';

/**
 * Our own server called from the browser with the session cookie, for an account with no gateway (M1-3 in
 * docs/plans/mobile.md). Its /api/v1 answers in the gateway's shapes, so the same pages read either one.
 */

/** What our server keeps. Chats, inboxes, messages and gateway settings exist only on a gateway. */
const KEPT_HERE = /^\/api\/(jobs|sources|instructions)(?=[/?]|$)/;

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new GatewayError('The dashboard could not be reached. Check your internet connection, then try again.', 503, 'OFFLINE');
  }
  if (response.status === 401) throw new GatewayError('Your sign-in has ended. Reload the page to sign in again.', 401, 'UNAUTHORIZED');
  if (!response.ok) throw errorFrom(response.status, await response.json().catch(() => null));
  return response;
}

async function account<T extends z.ZodType>(path: string, schema: T, init?: RequestInit): Promise<z.infer<T>> {
  return dataFrom(await (await send(path, init)).json(), schema);
}

/** The gateway's path on our server. Anything not kept here is refused without a request. */
function hostedPath(path: string): string {
  if (!KEPT_HERE.test(path)) throw new GatewayError('This needs the Job Gateway app.', 404, 'NEEDS_GATEWAY');
  return path.replace('/api/', '/api/v1/');
}

const api = createGatewayApi(
  async (path, schema, init) => account(hostedPath(path), schema, init),
  async (path) => void (await send(hostedPath(path), { method: 'DELETE' })),
);

/** The signed-in account, and deleting it with everything our server keeps for it. */
export const readAccount = (): Promise<AccountDto> => account('/api/account', accountSchema);
export const deleteAccount = async (): Promise<void> => void (await send('/api/account', { method: 'DELETE', body: JSON.stringify({ confirm: 'DELETE' }) }));
export const signOutEverywhere = async (): Promise<void> => void (await send('/api/account/sessions', { method: 'DELETE' }));

export const readAgentKey = (): Promise<AgentKeyInfo> => account('/api/agent-key', agentKeySchema);
export const makeAgentKey = async (): Promise<string> => (await account('/api/agent-key', newAgentKeySchema, { method: 'POST' })).key;
export const removeAgentKey = async (): Promise<void> => void (await send('/api/agent-key', { method: 'DELETE' }));

/** The skills this person suggested, newest first, and a new one. */
export const mySuggestions = async (): Promise<MySuggestion[]> => (await account('/api/skill-suggestions', z.object({ items: z.array(mySuggestionSchema) }))).items;
export const suggestSkill = (input: SuggestionInput): Promise<MySuggestion> => account('/api/skill-suggestions', mySuggestionSchema, { method: 'POST', body: JSON.stringify(input) });

/** The account's gateways, last reached first. */
export const savedGateways = async (): Promise<SavedGatewayDto[]> => (await account('/api/gateways', z.object({ items: z.array(savedGatewaySchema) }))).items;
export const removeSavedGateway = async (id: string): Promise<void> => void (await send(`/api/gateways/${encodeURIComponent(id)}`, { method: 'DELETE' }));

/** Asks for a key one gateway keeps a copy of its website jobs here with; the browser hands it straight to that gateway. */
export const startCopy = async (id: string): Promise<string> => (await account(`/api/gateways/${encodeURIComponent(id)}/copy`, z.object({ key: z.string() }), { method: 'POST' })).key;
/** Stops the copy and deletes it here; the gateway keeps its own data. */
export const stopCopy = async (id: string): Promise<void> => void (await send(`/api/gateways/${encodeURIComponent(id)}/copy`, { method: 'DELETE' }));
/** What the owner did on the copy that still waits for the gateway, and what the gateway refused. */
export const copyChanges = (): Promise<CopyChanges> => account('/api/v1/changes', copyChangesSchema);
export const dismissCopyChange = async (id: string): Promise<void> => void (await send(`/api/v1/changes/${encodeURIComponent(id)}`, { method: 'DELETE' }));

export const hostedGateway: GatewayApi = {
  ...api,
  /** The setup steps of website-only mode, in the gateway's shape. */
  onboarding: async () => {
    const [sweeps, instructions, agentKey, newest] = await Promise.all([api.sweepSummary(), api.instructions(), readAgentKey(), api.jobs({ limit: 1 })]);
    return hostedOnboarding({ sites: sweeps.watched, instructions, agentKey, firstJob: newest.items.length > 0 }, new Date());
  },
};

/** The same server when its website jobs are a gateway's copy: the agent works on the gateway, so it is no step here. */
export const copyGateway: GatewayApi = {
  ...api,
  onboarding: async () => {
    const [sweeps, instructions] = await Promise.all([api.sweepSummary(), api.instructions()]);
    return copyOnboarding(sweeps.watched, instructions);
  },
};

/** The owner's email switches and how many of their browsers allow notifications (M1-5). */
export const readNotifications = (): Promise<NotificationSettings> => account('/api/notifications', notificationSettingsSchema);
export const setEmailNotifications = (body: NotificationSettingsBody): Promise<NotificationSettings> =>
  account('/api/notifications', notificationSettingsSchema, { method: 'PATCH', body: JSON.stringify(body) });
/** This browser's push address (PushSubscription.toJSON()), kept for the account. */
export const saveBrowserPush = async (subscription: PushSubscriptionJSON): Promise<void> => void (await send('/api/notifications/push', { method: 'POST', body: JSON.stringify(subscription) }));
export const removeBrowserPush = async (endpoint: string): Promise<void> => void (await send('/api/notifications/push', { method: 'DELETE', body: JSON.stringify({ endpoint }) }));
export const sendTestNotification = (): Promise<{ emailed: boolean; pushed: number }> =>
  account('/api/notifications/test', z.object({ emailed: z.boolean(), pushed: z.number() }), { method: 'POST' });
