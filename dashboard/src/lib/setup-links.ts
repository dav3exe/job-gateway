import { onOurServer, type DataSource } from '@/lib/settled-source';

/** Where setup is done: on the Gateway page, or on the Sources and Agent pages when website jobs come from our server. */
const GATEWAY_LINKS = { setup: '/gateway#setup', instructions: '/gateway#instructions', startAgent: '/gateway#start-agent' } as const;
const HOSTED_LINKS = { setup: '/sources?tab=sites#add-site', instructions: '/agent#instructions', startAgent: '/agent#agent-key' } as const;

/** A copy's agent works on the gateway, so starting it is done there. */
const COPY_LINKS = { ...HOSTED_LINKS, startAgent: '/gateway' } as const;

export const setupLinks = (source: DataSource) => (source === 'hosted' ? HOSTED_LINKS : source === 'copy' ? COPY_LINKS : GATEWAY_LINKS);

/** The instructions editor with one source chosen in its For dropdown: chat:<id>, site:<id> or inbox:<id>. */
export const instructionsHref = (source: DataSource, forValue: string): string =>
  `${onOurServer(source) ? '/agent' : '/gateway'}?for=${encodeURIComponent(forValue)}#instructions`;
