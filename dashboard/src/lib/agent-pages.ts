/** The Agent page's own pages, chosen by the switcher under its title and kept in the address (?view=). */
export const AGENT_VIEWS = ['work', 'instructions', 'skills', 'notifications'] as const;
export type AgentView = (typeof AGENT_VIEWS)[number];

/** The page each section is on, for links that name only the section (/agent#notifications, as emails already sent do). */
export const VIEW_OF_SECTION: Record<string, AgentView> = {
  approval: 'work',
  instructions: 'instructions',
  'agent-key': 'instructions',
  notes: 'instructions',
  skills: 'skills',
  notifications: 'notifications',
  notices: 'notifications',
};

/** Work is what the page opens on, so it stays out of the address. */
export const agentPageHref = (view: AgentView): string => (view === 'work' ? '/agent' : `/agent?view=${view}`);

/** The instructions editor, with one app, chat, website or inbox chosen in it, or everything. */
export const instructionsHref = (forValue?: string): string =>
  `${agentPageHref('instructions')}${forValue === undefined || forValue === 'general' ? '' : `&for=${encodeURIComponent(forValue)}`}#instructions`;
