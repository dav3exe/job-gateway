import { Router } from 'express';
import type { createChatController } from '../controllers/chat.controller.js';
import type { createEventsController } from '../controllers/events.controller.js';
import type { createJobController } from '../controllers/job.controller.js';
import type { createMessageController } from '../controllers/message.controller.js';
import type { createSessionController } from '../controllers/session.controller.js';

export interface Controllers {
  chats: ReturnType<typeof createChatController>;
  events: ReturnType<typeof createEventsController>;
  jobs: ReturnType<typeof createJobController>;
  messages: ReturnType<typeof createMessageController>;
  session: ReturnType<typeof createSessionController>;
}

/** Every route here sits behind the API key middleware mounted in app.ts. */
export function createRouter({ chats, events, jobs, messages, session }: Controllers): Router {
  const router = Router();

  router.get('/health', session.health);
  router.get('/capabilities', session.capabilities);
  router.get('/events', events.stream);
  router.post('/session/logout', session.logout);

  router.get('/chats', chats.list);
  router.get('/chats/:id', chats.get);
  router.patch('/chats/:id', chats.update);
  router.get('/chats/:id/messages', chats.listMessages);
  router.delete('/chats/:id/messages', chats.purgeMessages);

  router.get('/messages', messages.list);
  router.get('/search', messages.search);
  router.get('/messages/:id/media', messages.media);

  router.get('/jobs', jobs.list);
  // Before /jobs/:id, so "summary" is not read as an id.
  router.get('/jobs/summary', jobs.summary);
  router.get('/jobs/:id', jobs.get);
  router.patch('/jobs/:id', jobs.update);

  return router;
}
