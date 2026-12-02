/**
 * Prints what the gateway has stored: monitored chats first, with message counts.
 * Local use only. Chat names are shown because this runs on your own machine.
 */
import { loadEnv } from '../src/config/env.js';
import { createPrismaClient } from '../src/lib/prisma.js';

const env = loadEnv();
const prisma = createPrismaClient(env.DATABASE_URL);

const chats = await prisma.chat.findMany({
  orderBy: [{ monitored: 'desc' }, { updatedAt: 'desc' }],
  include: { _count: { select: { messages: true } } },
});

const rows = chats.map((chat) => ({
  id: chat.id,
  type: chat.type,
  role: chat.role ?? '',
  monitored: chat.monitored ? 'yes' : 'no',
  messages: chat._count.messages,
  name: (chat.name ?? '').slice(0, 40),
}));

console.table(rows.filter((row) => row.monitored === 'yes'));
console.log(`${String(chats.length)} chats known, ${String(rows.filter((row) => row.monitored === 'yes').length)} monitored.`);

const latest = await prisma.message.findMany({
  orderBy: { sentAt: 'desc' },
  take: 5,
  select: { sentAt: true, type: true, origin: true, isForwarded: true, text: true, chat: { select: { role: true } } },
});
console.log('\nLatest stored messages:');
for (const message of latest) {
  const preview = (message.text ?? '').replace(/\s+/g, ' ').slice(0, 60);
  console.log(
    `${message.sentAt.toISOString()}  ${message.chat.role ?? '-'}  ${message.type}  ${message.origin}` +
      `${message.isForwarded ? '  forwarded' : ''}  ${preview}`,
  );
}

await prisma.$disconnect();
