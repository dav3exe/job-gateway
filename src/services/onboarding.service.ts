import type { AgentPresence } from '../lib/agent-presence.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { ProfileDto, ProfileNeed, ProfileService } from './profile.service.js';
import { isTelegramJid } from '../telegram/normalize.js';
import type { WhatsappAdapter } from '../whatsapp/whatsapp-adapter.js';

/**
 * done: finished. needs_you: waiting on the owner (scan the code, pick chats, write instructions).
 * waiting: set up, waiting on something outside (a quiet group's first message, an agent to connect).
 * optional: not needed to start, not done yet.
 */
export type StepState = 'done' | 'needs_you' | 'waiting' | 'optional';

export interface OnboardingStep {
  id: 'whatsapp' | 'chats' | 'inboxes' | 'sites' | 'instructions' | 'agent' | 'profile';
  state: StepState;
  required: boolean;
  /** A short fact for the step's line, such as "2 chats watched" or "Scan the code". */
  detail: string;
}

export interface OnboardingStatus {
  steps: OnboardingStep[];
  /** Required steps done. */
  done: number;
  required: number;
  /** A job (not a duplicate) has been stored: the moment the setup has paid off. */
  firstJob: boolean;
  /** Every required step done and the first job in: the checklist can go away by itself. */
  complete: boolean;
  /** Watched groups and channels with no stored message yet (WhatsApp sends history only after a new post). */
  quietChats: { id: string; name: string }[];
}

const plural = (count: number, word: string, many = `${word}s`) => `${String(count)} ${count === 1 ? word : many}`;

const NEEDS: Record<ProfileNeed, string> = { fullName: 'full name', email: 'email', experience: "CV, or one job you've had" };

function profileStep({ done, empty, missing, needsCheck }: ProfileDto): OnboardingStep {
  const detail = done
    ? 'Filled in'
    : empty
      ? 'Your agent fills it in, then you check it'
      : missing.length > 0
        ? `Still needs your ${missing.map((need) => NEEDS[need]).join(', and your ')}`
        : needsCheck
          ? 'Check what your agent filled in'
          : '';
  return { id: 'profile', state: done ? 'done' : 'needs_you', required: true, detail };
}

/** Where a new owner stands, worked out from data the gateway already has; nothing is stored. */
export class OnboardingService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly whatsapp: Pick<WhatsappAdapter, 'status' | 'pendingLinkCode'>,
    private readonly presence?: AgentPresence,
    /** Set when Telegram is turned on; with neither chat app on, choosing chats is not required. */
    private readonly telegram?: { status(): 'off' | 'open' | 'paused' },
    /** Without it there is no profile step. */
    private readonly profile?: Pick<ProfileService, 'get'>,
  ) {}

  async status(): Promise<OnboardingStatus> {
    const [watched, inboxes, sites, general, jobs, profile] = await Promise.all([
      this.prisma.chat.findMany({
        where: { monitored: true },
        select: { id: true, jid: true, name: true, type: true, role: true, _count: { select: { messages: true } } },
      }),
      this.prisma.emailAccount.count({ where: { enabled: true } }),
      this.prisma.source.count({ where: { enabled: true } }),
      this.prisma.platformSetting.findUnique({ where: { platform: 'general' }, select: { instructions: true } }),
      this.prisma.jobPost.count({ where: { status: { not: 'duplicate' } } }),
      this.profile?.get(),
    ]);

    // Job sources are the groups and channels the owner chose (role job_source); their own saved chats do not count.
    const sources = watched.filter((chat) => chat.role === 'job_source');
    const quietChats = sources
      .filter((chat) => chat._count.messages === 0)
      // Never the raw WhatsApp or Telegram id: agents read this list too, and ids are not returned anywhere else.
      .map((chat) => ({ id: chat.id, name: chat.name ?? 'Unnamed chat' }));

    const whatsappState = this.whatsapp.status();
    const linkWaiting = this.whatsapp.pendingLinkCode?.() ?? null;
    const whatsappOff = whatsappState === 'off';
    // An owner who reads jobs from websites or alert inboxes does not need a chat app, so linking WhatsApp and
    // choosing chats are only required while nothing else gives the gateway jobs to read (Chloe's Mac test, 16 Dec 2026).
    const otherSources = inboxes > 0 || sites > 0;
    // Once WhatsApp groups are watched, WhatsApp stays required whatever else is set up: an unlinked WhatsApp then
    // means missed jobs, and the dashboard warns only about required steps.
    const whatsappNeeded = !otherSources || sources.some((chat) => !isTelegramJid(chat.jid));
    const whatsapp: OnboardingStep =
      whatsappOff
        ? { id: 'whatsapp', state: 'optional', required: false, detail: 'Off (WHATSAPP_ENABLED=false in .env)' }
        : whatsappState === 'open' || whatsappState === 'paused'
          ? { id: 'whatsapp', state: 'done', required: whatsappNeeded, detail: whatsappState === 'paused' ? 'Linked, paused' : 'Linked' }
          : linkWaiting
            ? { id: 'whatsapp', state: 'needs_you', required: whatsappNeeded, detail: 'Scan the code with your phone' }
            : !whatsappNeeded
              ? { id: 'whatsapp', state: 'optional', required: false, detail: 'Not linked. Only needed to read WhatsApp groups' }
              : { id: 'whatsapp', state: 'waiting', required: true, detail: whatsappState === 'logged_out' ? 'Unlinked: restart the gateway to get a new code' : 'Starting the link' };

    // Choosing chats is only required while a chat app is on (Telegram counts once it is turned on, connected or not).
    const chatAppOn = (!whatsappOff || this.telegram !== undefined) && (!otherSources || sources.length > 0);
    const chats: OnboardingStep =
      sources.length === 0
        ? chatAppOn
          ? { id: 'chats', state: 'needs_you', required: true, detail: 'No job groups or channels watched yet' }
          : { id: 'chats', state: 'optional', required: false, detail: otherSources ? 'Only needed to read chat groups' : 'No chat app on' }
        : quietChats.length === sources.length
          ? { id: 'chats', state: 'waiting', required: chatAppOn, detail: `${plural(sources.length, 'chat')} watched, waiting for a first message` }
          : { id: 'chats', state: 'done', required: chatAppOn, detail: `${plural(sources.length, 'chat')} watched` };

    const instructionsText = general?.instructions?.trim() ?? '';
    const presence = this.presence?.snapshot();
    const listening = presence?.listening ?? 0;
    const working = presence?.working ?? false;

    const steps: OnboardingStep[] = [
      whatsapp,
      chats,
      { id: 'inboxes', state: inboxes > 0 ? 'done' : 'optional', required: false, detail: inboxes > 0 ? `${plural(inboxes, 'inbox', 'inboxes')} on` : 'No alert email inbox yet' },
      { id: 'sites', state: sites > 0 ? 'done' : 'optional', required: false, detail: sites > 0 ? `${plural(sites, 'site')} watched` : 'No job site yet' },
      {
        id: 'instructions',
        state: instructionsText ? 'done' : 'needs_you',
        required: true,
        detail: instructionsText ? 'Written' : 'Not written yet',
      },
      {
        id: 'agent',
        state: listening > 0 || working ? 'done' : 'waiting',
        required: true,
        detail: working ? 'Working' : listening > 0 ? 'Listening' : 'No agent listening yet',
      },
      // Last: the agent fills it in, so it has to be running first.
      ...(profile ? [profileStep(profile)] : []),
    ];
    const required = steps.filter((step) => step.required);
    const done = required.filter((step) => step.state === 'done').length;
    return {
      steps,
      done,
      required: required.length,
      firstJob: jobs > 0,
      complete: done === required.length && jobs > 0,
      quietChats,
    };
  }
}
