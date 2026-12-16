import type { Onboarding, OnboardingStep } from '@/schemas/gateway.schema';

/** The setup steps that give the gateway somewhere to read jobs from. */
const SOURCE_STEPS: ReadonlySet<OnboardingStep['id']> = new Set(['chats', 'inboxes', 'sites']);

/**
 * Only a gateway with nowhere to read jobs from (no watched chat, alert inbox or job site) is "not set up".
 * Anything else that is open, such as unwritten instructions, is named as itself, never as unfinished setup
 * (Tolu, 12 Dec 2026). False when the gateway is too old to report setup.
 */
export function hasNoSources(onboarding: Onboarding | null): boolean {
  return onboarding !== null && !onboarding.steps.some((step) => SOURCE_STEPS.has(step.id) && step.state === 'done');
}

/** A required setup step that is still open (instructions, agent, WhatsApp), or undefined. */
export function openStep(onboarding: Onboarding | null, id: OnboardingStep['id']): OnboardingStep | undefined {
  return onboarding?.steps.find((step) => step.id === id && step.required && step.state !== 'done');
}
