/**
 * React Query keys for gateway data, general to specific, so a mutation can invalidate a whole family.
 * Every value a request depends on is in its key. Pages add their keys here as they move to the browser.
 */
export const gatewayKeys = {
  all: ['gateway'] as const,
  /** Whether the paired gateway answers at all (useGatewayAnswers). */
  answering: () => [...gatewayKeys.all, 'answering'] as const,
  health: () => [...gatewayKeys.all, 'health'] as const,
  /** Everything built from jobs: lists, decisions, drafts, counts. Job mutations invalidate this. */
  jobs: () => [...gatewayKeys.all, 'jobs'] as const,
  job: (id: string) => [...gatewayKeys.jobs(), 'detail', id] as const,
  /** Emails waiting for the owner. With the jobs, because answering one changes its job. */
  replies: () => [...gatewayKeys.jobs(), 'replies'] as const,
  replyJobs: (ids: string[]) => [...gatewayKeys.jobs(), 'reply-jobs', ids] as const,
  jobHistory: (id: string) => [...gatewayKeys.jobs(), 'history', id] as const,
  jobList: (params: Record<string, string | number | undefined>) => [...gatewayKeys.jobs(), 'list', params] as const,
  /** One page of the Agent page's decisions (see decisionPage there). */
  decisions: (status: string | undefined, cursor: string | undefined) => [...gatewayKeys.jobs(), 'decisions', { status, cursor }] as const,
  /** Home's latest few decisions and every waiting draft (each read page by page). */
  latestDecisions: () => [...gatewayKeys.jobs(), 'latest-decisions'] as const,
  pendingDrafts: () => [...gatewayKeys.jobs(), 'pending-drafts'] as const,
  /** What waits on the copy for its gateway (M1-4). With the jobs, because what the owner does to them adds to it. */
  copyChanges: () => [...gatewayKeys.jobs(), 'copy-changes'] as const,
  /** Counts per status; `since` is a named window ("last-24h") worked out when it is read. */
  summary: (kind: string | undefined, since: string | undefined) => [...gatewayKeys.jobs(), 'summary', { kind, since }] as const,
  capabilities: () => [...gatewayKeys.all, 'capabilities'] as const,
  sweepSummary: () => [...gatewayKeys.all, 'sweep-summary'] as const,
  instructions: () => [...gatewayKeys.all, 'instructions'] as const,
  /** Where each skill offered to the agent stands (S2). Under all, so the agent's report refreshes it. */
  skillStates: () => [...gatewayKeys.all, 'skill-states'] as const,
  /** What our team told the agent (A2). Under all, so a new one, or the agent reading it, refreshes the page. */
  notices: () => [...gatewayKeys.all, 'notices'] as const,
  onboarding: () => [...gatewayKeys.all, 'onboarding'] as const,
  /** Whether this gateway keeps a copy of its website jobs in the account. */
  websiteSync: () => [...gatewayKeys.all, 'website-sync'] as const,
  jobSites: () => [...gatewayKeys.all, 'job-sites'] as const,
  emailInboxes: () => [...gatewayKeys.all, 'email-inboxes'] as const,
  notes: () => [...gatewayKeys.all, 'notes'] as const,
  profile: () => [...gatewayKeys.all, 'profile'] as const,
  /** Not under profile(), so saving the profile does not read them again by itself. */
  profileChanges: () => [...gatewayKeys.all, 'profile-changes'] as const,
  expectedReplies: () => [...gatewayKeys.all, 'expected-replies'] as const,
  /** How long messages are kept; the preview for a window the owner is choosing sits under it. */
  retention: () => [...gatewayKeys.all, 'retention'] as const,
  retentionPreview: (days: number) => [...gatewayKeys.retention(), 'preview', days] as const,
  /** Chats and their messages. Chat settings changes invalidate this. */
  chats: () => [...gatewayKeys.all, 'chats'] as const,
  suggestedChats: (platform?: string) => [...gatewayKeys.chats(), 'suggested', { platform }] as const,
  watchedChats: () => [...gatewayKeys.chats(), 'watched'] as const,
  chatList: (params: Record<string, string | number | boolean | undefined>) => [...gatewayKeys.chats(), 'list', params] as const,
  /** One chat's page of messages as the conversation shows it (a linked message is looked for first). */
  conversation: (chatId: string, at: Record<string, string | undefined>) => [...gatewayKeys.chats(), 'conversation', chatId, at] as const,
  /** A search by meaning, and the chat and messages around a chosen message result. */
  search: (params: Record<string, string | undefined>) => [...gatewayKeys.all, 'search', params] as const,
  searchContext: (messageId: string) => [...gatewayKeys.all, 'search', 'context', messageId] as const,
  messageList: (params: Record<string, string | number | undefined>) => [...gatewayKeys.all, 'messages', params] as const,
};

/** Kept on our server for the signed-in account, outside the gateway's family so its minute refresh leaves them alone. */
export const accountKeys = {
  me: () => ['account', 'me'] as const,
  gateways: () => ['account', 'gateways'] as const,
  agentKey: () => ['account', 'agent-key'] as const,
  /** The skills this person suggested, and what became of each (S3). */
  skillSuggestions: () => ['account', 'skill-suggestions'] as const,
  notifications: () => ['account', 'notifications'] as const,
};
