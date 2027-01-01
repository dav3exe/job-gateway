import express, { Router } from 'express';
import type { createAccountLinkController } from '../controllers/account-link.controller.js';
import type { createWebsiteSyncController } from '../controllers/website-sync.controller.js';
import type { createChatController } from '../controllers/chat.controller.js';
import type { createDictationController } from '../controllers/dictation.controller.js';
import type { createEmailAccountController } from '../controllers/email-account.controller.js';
import type { createAttentionController } from '../controllers/attention.controller.js';
import type { createEventsController } from '../controllers/events.controller.js';
import type { createFileLinkController } from '../controllers/file-link.controller.js';
import type { createInstructionsController } from '../controllers/instructions.controller.js';
import type { createJobController } from '../controllers/job.controller.js';
import type { createNoteController } from '../controllers/note.controller.js';
import type { createProfileController } from '../controllers/profile.controller.js';
import type { createReplyController } from '../controllers/reply.controller.js';
import type { createListingController } from '../controllers/listing.controller.js';
import type { createMessageController } from '../controllers/message.controller.js';
import type { createPairingController } from '../controllers/pairing.controller.js';
import type { createRetentionController } from '../controllers/retention.controller.js';
import type { createSessionController } from '../controllers/session.controller.js';
import type { createNoticeController } from '../controllers/notice.controller.js';
import type { createSkillController } from '../controllers/skill.controller.js';
import type { createSourceController } from '../controllers/source.controller.js';
import { ownerOnly } from '../middleware/api-key.js';

export interface Controllers {
  accountLink: ReturnType<typeof createAccountLinkController>;
  websiteSync: ReturnType<typeof createWebsiteSyncController>;
  chats: ReturnType<typeof createChatController>;
  dictation: ReturnType<typeof createDictationController>;
  emailAccounts: ReturnType<typeof createEmailAccountController>;
  attention: ReturnType<typeof createAttentionController>;
  events: ReturnType<typeof createEventsController>;
  fileLinks: ReturnType<typeof createFileLinkController>;
  instructions: ReturnType<typeof createInstructionsController>;
  jobs: ReturnType<typeof createJobController>;
  listings: ReturnType<typeof createListingController>;
  notes: ReturnType<typeof createNoteController>;
  profile: ReturnType<typeof createProfileController>;
  replies: ReturnType<typeof createReplyController>;
  notices: ReturnType<typeof createNoticeController>;
  messages: ReturnType<typeof createMessageController>;
  pairing: ReturnType<typeof createPairingController>;
  retention: ReturnType<typeof createRetentionController>;
  session: ReturnType<typeof createSessionController>;
  skills: ReturnType<typeof createSkillController>;
  sources: ReturnType<typeof createSourceController>;
}

/**
 * Every route here sits behind the API key middleware mounted in app.ts. Both keys may read and may
 * create or update jobs and sources; ownerOnly routes need the owner key (API_KEY).
 */
export function createRouter({ accountLink, attention, chats, dictation, emailAccounts, events, fileLinks, instructions, jobs, listings, messages, notes, notices, pairing, profile, replies, retention, session, skills, sources, websiteSync }: Controllers): Router {
  const router = Router();

  router.get('/health', session.health);
  router.get('/capabilities', session.capabilities);
  router.get('/events', events.stream);
  router.post('/session/logout', ownerOnly, session.logout);
  router.get('/session/link-code', ownerOnly, session.linkCode);
  router.post('/session/:app/pause', ownerOnly, session.pause);
  router.post('/session/:app/resume', ownerOnly, session.resume);
  router.get('/onboarding', session.onboarding);

  router.get('/chats', chats.list);
  router.get('/chats/:id', chats.get);
  router.patch('/chats/:id', ownerOnly, chats.update);
  router.get('/chats/:id/messages', chats.listMessages);
  // Pictures are the owner's: the dashboard shows them through its own signed-in route.
  router.get('/chats/:id/picture', ownerOnly, chats.picture);
  router.delete('/chats/:id/messages', ownerOnly, chats.purgeMessages);

  // How long messages are kept, and the daily clean-up: the owner's choice, never an agent's.
  router.get('/settings/retention', ownerOnly, retention.get);
  router.get('/settings/retention/preview', ownerOnly, retention.preview);
  router.put('/settings/retention', ownerOnly, retention.set);
  router.post('/settings/retention/run', ownerOnly, retention.runNow);

  router.get('/messages', messages.list);
  router.get('/search', messages.search);
  router.get('/messages/:id/media', messages.media);
  // Short-lived links for the hosted dashboard's <img> and <audio> (served at /api/files/..., see app.ts).
  router.post('/file-links', ownerOnly, fileLinks.create);

  router.get('/jobs', jobs.list);
  router.post('/jobs', jobs.create);
  // Before /jobs/:id, so "summary" is not read as an id.
  router.get('/jobs/summary', jobs.summary);
  router.get('/jobs/:id', jobs.get);
  router.patch('/jobs/:id', jobs.update);
  router.put('/jobs/:id/outcome', jobs.setOutcome);
  router.get('/jobs/:id/history', jobs.history);
  router.put('/jobs/:id/reply-clues', replies.setClues);
  // One outreach or application draft per job. The agent saves and marks sent; only the owner approves.
  router.put('/jobs/:id/draft', jobs.saveDraft);
  router.post('/jobs/:id/draft/approve', ownerOnly, jobs.approveDraft);
  router.post('/jobs/:id/draft/changes', ownerOnly, jobs.requestDraftChanges);
  router.post('/jobs/:id/draft/sent', jobs.markDraftSent);
  // What the agent entered in a website application form: the fields (JSON), then optionally a screenshot of the
  // page (the raw image, up to 5 MB; only this route reads more than 64 KB).
  router.put('/jobs/:id/draft/capture', jobs.attachCapture);
  router.put(
    '/jobs/:id/draft/capture/:stage/screenshot',
    express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '5mb' }),
    jobs.captureScreenshot,
  );
  // The writing checks on text an agent is about to send (send setting "send"), without saving a draft.
  router.post('/writing/check', jobs.checkWriting);

  // Listings the gateway read from job sites' feeds (W1). Before /listings/:id, so "dismiss" is not read as an id.
  router.get('/listings', listings.list);
  router.post('/listings/dismiss', listings.dismiss);
  router.get('/listings/:id', listings.get);
  router.post('/listings/:id/report', listings.report);

  // The owner's profile (P2), for filling in applications. Agents read and change it too; what they changed is kept,
  // and only the owner undoes a change or removes a document. The file is the raw request body, up to 10 MB.
  router.get('/profile', profile.get);
  router.patch('/profile', profile.update);
  router.post('/profile/check', profile.check);
  router.get('/profile/changes', ownerOnly, profile.changes);
  router.post('/profile/changes/:id/undo', ownerOnly, profile.undo);
  router.post('/profile/documents', express.raw({ type: 'application/octet-stream', limit: '10mb' }), profile.addDocument);
  router.get('/profile/documents/:id', profile.document);
  router.patch('/profile/documents/:id', profile.updateDocument);
  router.delete('/profile/documents/:id', ownerOnly, profile.removeDocument);

  // How the owner likes things done (P2): agents read these with the instructions, and save, reword or remove one in the
  // owner's words. Before /notes/:id, so "seen" is not read as an id.
  router.get('/notes', notes.list);
  router.post('/notes', notes.save);
  router.post('/notes/seen', ownerOnly, notes.markSeen);
  router.patch('/notes/:id', ownerOnly, notes.update);
  router.post('/notes/:id/remove', notes.remove);
  router.post('/notes/:id/restore', ownerOnly, notes.restore);

  // Employers' replies found in the inboxes the owner allows (O1-d): the emails only, never which inbox. Who they are
  // waiting to hear from comes with the address they applied with, so that list is the owner's.
  router.get('/replies', replies.list);
  router.get('/replies/expected', ownerOnly, replies.expected);
  router.post('/replies/:id/report', replies.report);
  router.put('/replies/:id/job', replies.setJob);

  router.get('/sources', sources.list);
  router.get('/sources/sweeps', sources.sweepSummary);
  router.post('/sources', sources.create);
  router.get('/sources/:id', sources.get);
  router.get('/sources/:id/logo', ownerOnly, sources.logo);
  router.patch('/sources/:id', sources.update);
  router.post('/sources/:id/checks', sources.recordCheck);
  // Help for sweeps the agent does itself (W1-3): which links are new, and a page read as short text.
  router.post('/sources/:id/seen', sources.checkUrls);
  router.get('/sources/:id/page', sources.readPage);
  router.post('/sources/:id/sweep', ownerOnly, sources.sweepNow);
  router.delete('/sources/:id', ownerOnly, sources.remove);

  // Job alert inboxes hold app passwords: owner only, every route, and never offered over MCP.
  router.get('/email-accounts', ownerOnly, emailAccounts.list);
  router.post('/email-accounts', ownerOnly, emailAccounts.create);
  router.get('/email-accounts/:id', ownerOnly, emailAccounts.get);
  router.patch('/email-accounts/:id', ownerOnly, emailAccounts.update);
  router.delete('/email-accounts/:id', ownerOnly, emailAccounts.remove);

  // Browsers paired for the hosted dashboard (pairing itself is in app.ts, before the key check).
  router.get('/devices', ownerOnly, pairing.list);
  router.put('/devices/current', ownerOnly, pairing.setCurrent);
  router.delete('/devices/:id', ownerOnly, pairing.remove);
  router.get('/attention', ownerOnly, attention.get);

  // The website account this gateway's agent works for (docs/plans/mobile.md, M1-A).
  router.get('/account-link', ownerOnly, accountLink.get);
  router.put('/account-link', ownerOnly, accountLink.set);

  // The copy of website jobs in that account, for the owner's phone (M1-4).
  router.get('/website-sync', ownerOnly, websiteSync.get);
  router.put('/website-sync', ownerOnly, websiteSync.start);
  router.delete('/website-sync', ownerOnly, websiteSync.stop);

  // Agents read the owner's instructions; only the owner writes them.
  router.get('/instructions', instructions.get);
  router.put('/instructions/:platform', ownerOnly, instructions.setPlatform);

  // Skills from the catalogue (milestone S2): only the owner offers one or asks for its removal; the agent reads
  // what waits, asks the owner in its own chat, and reports. The offer body (a whole skill) may be up to 1 MB.
  router.get('/skills', skills.list);
  router.get('/skills/offers', skills.waiting);
  router.post('/skills/offers', ownerOnly, skills.offer);
  router.put('/skills/offers/:id', skills.report);
  router.post('/skills/:slug/removal', ownerOnly, skills.requestRemoval);

  // Notices from the Job Gateway team (milestone A2), which the gateway reads from the website.
  router.get('/notices', notices.list);
  router.post('/notices/:id/read', notices.markRead);

  // Dashboard dictation: raw 16 kHz mono 16-bit audio, about 90 seconds at most.
  router.post('/transcribe', ownerOnly, express.raw({ type: 'application/octet-stream', limit: '3mb' }), dictation.transcribe);
  // Dictated instructions the owner's agent tidies (misheard words, punctuation): the dashboard
  // queues and checks them, the agent lists and completes them. Kept in memory only.
  router.post('/dictation', ownerOnly, dictation.create);
  router.get('/dictation', dictation.listPending);
  router.get('/dictation/:id', ownerOnly, dictation.get);
  router.put('/dictation/:id', dictation.complete);

  return router;
}
