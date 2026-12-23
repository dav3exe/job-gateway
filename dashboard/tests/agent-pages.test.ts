import { describe, expect, it } from 'vitest';
import { agentPageHref, AGENT_VIEWS, instructionsHref, VIEW_OF_SECTION } from '@/lib/agent-pages';
import { selfChatName } from '@/lib/job-view';
import { setupLinks } from '@/lib/setup-links';

describe('the Agent page’s own pages', () => {
  it('opens on the work, and names the others in the address', () => {
    expect(AGENT_VIEWS.map(agentPageHref)).toEqual(['/agent', '/agent?view=instructions', '/agent?view=skills', '/agent?view=notifications']);
  });

  it('links to the instructions for everything, or for one source', () => {
    expect(instructionsHref()).toBe('/agent?view=instructions#instructions');
    expect(instructionsHref('general')).toBe('/agent?view=instructions#instructions');
    expect(instructionsHref('chat:a b')).toBe('/agent?view=instructions&for=chat%3Aa%20b#instructions');
  });

  it('sends every setup link to the page its section is on', () => {
    for (const source of ['gateway', 'hosted', 'copy'] as const) {
      for (const href of Object.values(setupLinks(source)).filter((link) => link.startsWith('/agent'))) {
        const url = new URL(href, 'https://app.example.com');
        expect(url.searchParams.get('view')).toBe(VIEW_OF_SECTION[url.hash.slice(1)]);
      }
    }
  });
});

describe('the owner’s own chats', () => {
  it('says which one it is', () => {
    expect(selfChatName({ name: 'Yourself', platform: 'whatsapp' })).toBe('Yourself');
    expect(selfChatName({ name: 'Sam work', platform: 'whatsapp' })).toBe('Your other number');
    expect(selfChatName({ name: null, platform: 'whatsapp' })).toBe('Your other number');
    expect(selfChatName({ name: 'Saved Messages', platform: 'telegram' })).toBe('Saved Messages');
  });
});
