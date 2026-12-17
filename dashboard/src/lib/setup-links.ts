import type { DataSource } from '@/components/data-source';

/** Where setup is done: on the Gateway page, or without a gateway on the Sources and Agent pages. */
const GATEWAY_LINKS = { setup: '/gateway#setup', instructions: '/gateway#instructions', startAgent: '/gateway#start-agent' } as const;
const HOSTED_LINKS = { setup: '/sources?tab=sites#add-site', instructions: '/agent#instructions', startAgent: '/agent#agent-key' } as const;

export const setupLinks = (source: DataSource) => (source === 'hosted' ? HOSTED_LINKS : GATEWAY_LINKS);

/** The instructions editor with one source chosen in its For dropdown: chat:<id>, site:<id> or inbox:<id>. */
export const instructionsHref = (source: DataSource, forValue: string): string =>
  `${source === 'hosted' ? '/agent' : '/gateway'}?for=${encodeURIComponent(forValue)}#instructions`;
