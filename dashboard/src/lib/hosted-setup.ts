import type { AgentKeyInfo } from '@/schemas/agent-key.schema';
import type { Instructions, Onboarding, OnboardingStep } from '@/schemas/gateway.schema';

/** A daily agent that has not called for this long has stopped, not just run late. */
const AGENT_QUIET_MS = 3 * 24 * 3_600_000;

interface HostedSetup {
  /** Websites that are switched on. */
  sites: number;
  instructions: Instructions;
  agentKey: AgentKeyInfo;
  firstJob: boolean;
}

function agentStep(agentKey: AgentKeyInfo, now: Date): Pick<OnboardingStep, 'state' | 'detail'> {
  if (!agentKey) return { state: 'needs_you', detail: 'It searches your websites and writes your applications. Make it a key, then paste the instructions into it.' };
  if (!agentKey.lastRunAt) return { state: 'waiting', detail: 'Your key is made. Paste the instructions into your agent and start it.' };
  const quiet = now.getTime() - Date.parse(agentKey.lastRunAt) > AGENT_QUIET_MS;
  return quiet ? { state: 'needs_you', detail: 'It has not run for more than 3 days. Start it again, or check its schedule.' } : { state: 'done', detail: 'It has run in the last 3 days.' };
}

/** Where setup stands without a gateway: somewhere to search, what to look for, and an agent to do it. */
export function hostedOnboarding({ sites, instructions, agentKey, firstJob }: HostedSetup, now: Date): Onboarding {
  const written = [instructions.general, ...instructions.platforms, ...instructions.sources].some((level) => Boolean(level.instructions));
  const steps: OnboardingStep[] = [
    sites > 0
      ? { id: 'sites', required: true, state: 'done', detail: `${String(sites)} ${sites === 1 ? 'website' : 'websites'} to search.` }
      : { id: 'sites', required: true, state: 'needs_you', detail: 'The job boards or search pages your agent looks through.' },
    written
      ? { id: 'instructions', required: true, state: 'done', detail: 'Written.' }
      : { id: 'instructions', required: true, state: 'needs_you', detail: 'The roles, places and pay you want, and what to skip.' },
    { id: 'agent', required: true, ...agentStep(agentKey, now) },
  ];
  const done = steps.filter((step) => step.state === 'done').length;
  return { steps, done, required: steps.length, firstJob, complete: done === steps.length && firstJob, quietChats: [] };
}
