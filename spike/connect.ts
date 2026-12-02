/**
 * Milestone 0 spike. Throwaway code: nothing in src/ may import it.
 *
 * Links a WhatsApp account through Baileys, receives events and records only redacted facts about them:
 * event names, counts, chat kinds, content types and identity shapes (LID vs phone). Message text,
 * names and raw identifiers are never printed. It never sends anything.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  getContentType,
  normalizeMessageContent,
  proto,
  useMultiFileAuthState,
  type BaileysEventMap,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { Redactor, classifyJid } from './redact.js';
import { Stats } from './stats.js';

const DATA_DIR = join(import.meta.dirname, 'data');
const AUTH_DIR = join(DATA_DIR, 'auth');
const FIXTURE_DIR = join(import.meta.dirname, 'fixtures');
const SUMMARY_PATH = join(DATA_DIR, 'summary.json');
const TARGETS_PATH = join(DATA_DIR, 'targets.json');

const config = readConfig();
mkdirSync(AUTH_DIR, { recursive: true });
if (config.captureFixtures) mkdirSync(FIXTURE_DIR, { recursive: true });

const redactor = new Redactor(join(DATA_DIR, 'hash-salt'));
const stats = new Stats();
// Baileys' own logs can contain raw JIDs, so they are silent unless asked for.
const baileysLogger = pino({ level: config.baileysLogLevel });

// Events whose payloads are worth keeping as fixtures. creds/connection/lid-mapping hold secrets or raw mappings.
const FIXTURE_EVENTS = new Set<string>([
  'messages.upsert',
  'messages.update',
  'messages.delete',
  'messages.reaction',
  'messaging-history.set',
  'chats.upsert',
  'chats.update',
  'groups.upsert',
  'groups.update',
  'group-participants.update',
  'newsletter.reaction',
  'newsletter.view',
  'newsletter-participants.update',
  'newsletter-settings.update',
]);
const FIXTURES_PER_SHAPE = 3;
const fixtureCounts = new Map<string, number>();

let socket: WASocket | undefined;
let reconnectAttempt = 0;
let pairingRequested = false;
let shuttingDown = false;
const targetGroupJids = new Set<string>();
// Both the LID and the phone JID of the user's other number, since a chat can arrive under either.
const selfJids = new Set<string>();
loadSelfContact();

function readConfig() {
  const pairingNumber = process.env.PAIRING_NUMBER?.trim() ?? '';
  if (pairingNumber && !/^\d{8,15}$/.test(pairingNumber)) {
    throw new Error('PAIRING_NUMBER must be digits only, with country code and no +, spaces or dashes.');
  }
  const levels = ['silent', 'fatal', 'error', 'warn', 'info', 'debug', 'trace'];
  const baileysLogLevel = process.env.BAILEYS_LOG_LEVEL ?? 'silent';
  if (!levels.includes(baileysLogLevel)) {
    throw new Error(`BAILEYS_LOG_LEVEL must be one of: ${levels.join(', ')}`);
  }
  return {
    pairingNumber,
    baileysLogLevel,
    captureFixtures: process.env.CAPTURE_FIXTURES === '1',
    targetGroup: process.env.TARGET_GROUP?.trim() ?? '',
    selfMarker: process.env.SELF_MARKER?.trim() || 'testing 1 2 3',
    syncFullHistory: process.env.SYNC_FULL_HISTORY !== '0',
  };
}

function log(message: string): void {
  console.log(`${new Date().toISOString()}  ${message}`);
}

function getStatusCode(error: unknown): number | undefined {
  if (
    typeof error === 'object' &&
    error !== null &&
    'output' in error &&
    typeof error.output === 'object' &&
    error.output !== null &&
    'statusCode' in error.output &&
    typeof error.output.statusCode === 'number'
  ) {
    return error.output.statusCode;
  }
  return undefined;
}

/** Numeric enum name, or the number itself when WhatsApp sends a value this Baileys version does not know. */
function enumName(names: Readonly<Record<number, string>>, value: number): string {
  const lookup: Readonly<Partial<Record<number, string>>> = names;
  return lookup[value] ?? String(value);
}

function saveFixture(event: string, shape: string, payload: unknown): void {
  if (!config.captureFixtures) return;
  const id = `${event}__${shape}`.replace(/[^a-zA-Z0-9_.-]/g, '-');
  const saved = fixtureCounts.get(id) ?? 0;
  if (saved >= FIXTURES_PER_SHAPE) return;
  fixtureCounts.set(id, saved + 1);
  const path = join(FIXTURE_DIR, `${id}__${String(saved + 1)}.json`);
  writeFileSync(path, `${JSON.stringify(redactor.redact(payload), null, 2)}\n`);
}

function describeContent(message: WAMessage): string {
  const content = normalizeMessageContent(message.message);
  const type = getContentType(content);
  if (type === 'protocolMessage') {
    const protocolType = content?.protocolMessage?.type;
    const name = protocolType === null || protocolType === undefined
      ? 'unknown'
      : enumName(proto.Message.ProtocolMessage.Type, protocolType);
    return `protocolMessage:${name}`;
  }
  if (type) return type;
  if (message.messageStubType) return `stub:${String(message.messageStubType)}`;
  return 'empty';
}

/** Which identifiers WhatsApp gave us for this message, without the identifiers themselves. */
function describeIdentity(message: WAMessage): string {
  const key = message.key;
  const parts = [`addressing=${key.addressingMode ?? 'unset'}`];
  if (key.remoteJidAlt) parts.push(`chatAlt=${classifyJid(key.remoteJidAlt)}`);
  if (key.participant) parts.push(`sender=${classifyJid(key.participant)}`);
  if (key.participantAlt) parts.push(`senderAlt=${classifyJid(key.participantAlt)}`);
  return parts.join(' ');
}

function handleMessagesUpsert(payload: BaileysEventMap['messages.upsert']): void {
  for (const message of payload.messages) {
    const chatKind = classifyJid(message.key.remoteJid);
    const content = describeContent(message);
    const identity = describeIdentity(message);
    const fromMe = message.key.fromMe ? 'me' : 'them';

    stats.count('messages.upsert:chatKind', `${payload.type}:${chatKind}`);
    stats.count('messages.upsert:content', `${chatKind}:${content}`);
    stats.count('messages.upsert:identity', `${chatKind}:${identity}`);
    stats.count('messages.upsert:fromMe', `${chatKind}:${fromMe}`);

    if (isSelfMarker(message, chatKind)) saveSelfContact(message);

    const source = targetSource(message);
    const prefix = source === 'group' ? 'TARGET  ' : source === 'self' ? 'SELF  ' : chatKind === 'newsletter' ? 'CHANNEL POST  ' : '';
    log(
      `${prefix}messages.upsert/${payload.type}  ${redactor.label(message.key.remoteJid)}  ` +
        `${content}  ${identity}  from=${fromMe}${source ? `  ${describeTextShape(message)}` : ''}`,
    );
    if (source) stats.count(`target-${source}`, `${payload.type}:${content}`);
    saveFixture('messages.upsert', `${payload.type}-${source ? `target-${source}` : chatKind}-${content}`, message);
  }
}

function messageText(message: WAMessage): string {
  const content = normalizeMessageContent(message.message);
  return (
    content?.conversation ??
    content?.extendedTextMessage?.text ??
    content?.imageMessage?.caption ??
    content?.videoMessage?.caption ??
    content?.documentMessage?.caption ??
    ''
  );
}

function isForwarded(message: WAMessage): boolean {
  const content = normalizeMessageContent(message.message);
  const contextInfo =
    content?.extendedTextMessage?.contextInfo ??
    content?.imageMessage?.contextInfo ??
    content?.videoMessage?.contextInfo ??
    content?.documentMessage?.contextInfo;
  return contextInfo?.isForwarded === true;
}

/** Proves the text a job post needs is there, without printing it: length, link count, email present. */
function describeTextShape(message: WAMessage): string {
  const text = messageText(message);
  const links = text.match(/https?:\/\/\S+/g)?.length ?? 0;
  const hasEmail = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(text);
  return (
    `textLength=${String(text.length)} links=${String(links)} email=${hasEmail ? 'yes' : 'no'} ` +
    `forwarded=${isForwarded(message) ? 'yes' : 'no'}`
  );
}

function targetSource(message: WAMessage): 'group' | 'self' | undefined {
  const { remoteJid, remoteJidAlt } = message.key;
  if (remoteJid && targetGroupJids.has(remoteJid)) return 'group';
  if ((remoteJid && selfJids.has(remoteJid)) || (remoteJidAlt && selfJids.has(remoteJidAlt))) return 'self';
  return undefined;
}

/** The user's other number identifies itself by sending the marker phrase (default "testing 1 2 3"). */
function isSelfMarker(message: WAMessage, chatKind: string): boolean {
  if (message.key.fromMe || (chatKind !== 'pn' && chatKind !== 'lid')) return false;
  return normalizeMarker(messageText(message)) === normalizeMarker(config.selfMarker);
}

function normalizeMarker(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function saveSelfContact(message: WAMessage): void {
  const before = selfJids.size;
  for (const jid of [message.key.remoteJid, message.key.remoteJidAlt]) {
    if (jid) selfJids.add(jid);
  }
  if (selfJids.size === before) return;
  writeFileSync(TARGETS_PATH, `${JSON.stringify({ selfJids: [...selfJids] }, null, 2)}\n`, { mode: 0o600 });
  log(`SELF contact saved: ${[...selfJids].map((jid) => redactor.label(jid)).join(', ')}`);
  stats.count('target-self', 'marker-received');
}

function loadSelfContact(): void {
  if (!existsSync(TARGETS_PATH)) return;
  const parsed: unknown = JSON.parse(readFileSync(TARGETS_PATH, 'utf8'));
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    'selfJids' in parsed &&
    Array.isArray(parsed.selfJids)
  ) {
    for (const jid of parsed.selfJids) {
      if (typeof jid === 'string') selfJids.add(jid);
    }
  }
}

/** Matches the configured group by name, case-insensitively. Only the match count and labels are printed. */
async function findTargetGroups(current: WASocket): Promise<void> {
  const groups = await current.groupFetchAllParticipating();
  const wanted = config.targetGroup.toLowerCase();
  targetGroupJids.clear();
  for (const group of Object.values(groups)) {
    if (group.subject.toLowerCase().includes(wanted)) targetGroupJids.add(group.id);
  }
  const labels = [...targetGroupJids].map((jid) => redactor.label(jid)).join(', ');
  log(
    `Target group "${config.targetGroup}": ${String(targetGroupJids.size)} match(es) out of ` +
      `${String(Object.keys(groups).length)} groups${labels ? ` -> ${labels}` : ''}`,
  );
  stats.count('target-group', `matches:${String(targetGroupJids.size)}`);
}

function handleTargetLookupError(error: unknown): void {
  log(`Target group lookup failed: ${error instanceof Error ? error.message : 'unknown error'}`);
}

function handleHistorySet(payload: BaileysEventMap['messaging-history.set']): void {
  const chatKinds: Record<string, number> = {};
  for (const chat of payload.chats) {
    const kind = classifyJid(chat.id);
    chatKinds[kind] = (chatKinds[kind] ?? 0) + 1;
    stats.count('history:chatKind', kind);
  }
  for (const message of payload.messages) {
    stats.count('history:messageKind', classifyJid(message.key.remoteJid));
  }
  stats.count('history:batches', String(payload.syncType ?? 'unknown'));
  stats.count('history:totals', 'chats', payload.chats.length);
  stats.count('history:totals', 'messages', payload.messages.length);
  stats.count('history:totals', 'contacts', payload.contacts.length);
  stats.count('history:totals', 'lidPnMappings', payload.lidPnMappings?.length ?? 0);

  const syncName = payload.syncType === null || payload.syncType === undefined
    ? 'unknown'
    : enumName(proto.HistorySync.HistorySyncType, payload.syncType);
  log(
    `messaging-history.set  sync=${syncName} progress=${String(payload.progress ?? '?')} ` +
      `chats=${String(payload.chats.length)} messages=${String(payload.messages.length)} ` +
      `contacts=${String(payload.contacts.length)} chatKinds=${JSON.stringify(chatKinds)}`,
  );
  saveFixture('messaging-history.set', syncName, {
    ...payload,
    chats: payload.chats.slice(0, 3),
    contacts: payload.contacts.slice(0, 3),
    messages: payload.messages.slice(0, 5),
    lidPnMappings: payload.lidPnMappings?.slice(0, 3),
  });
}

function handleConnectionUpdate(update: BaileysEventMap['connection.update']): void {
  if (update.qr) {
    if (config.pairingNumber && !pairingRequested && socket) {
      pairingRequested = true;
      const current = socket;
      current
        .requestPairingCode(config.pairingNumber)
        .then((code) => {
          log(`Pairing code: ${code}`);
          log('On your phone: WhatsApp > Linked devices > Link a device > Link with phone number instead.');
        })
        .catch((error: unknown) => {
          log(`Pairing code request failed: ${error instanceof Error ? error.message : 'unknown error'}`);
        });
    } else if (!config.pairingNumber) {
      log('Scan this QR code: WhatsApp > Linked devices > Link a device.');
      qrcode.generate(update.qr, { small: true });
    }
  }

  if (update.connection === 'open') {
    reconnectAttempt = 0;
    stats.markConnected();
    stats.count('connection', 'open');
    log(`Connected.${update.isNewLogin ? ' New login.' : ''}`);
    if (config.targetGroup && socket) findTargetGroups(socket).catch(handleTargetLookupError);
    return;
  }

  if (update.connection !== 'close') return;

  stats.markDisconnected();
  const statusCode = getStatusCode(update.lastDisconnect?.error);
  const reason = statusCode === undefined ? 'unknown' : enumName(DisconnectReason, statusCode);
  stats.count('disconnect', `${String(statusCode ?? 'none')}:${reason}`);
  if (shuttingDown) return;

  if (statusCode === DisconnectReason.loggedOut) {
    log('Logged out: the linked device was removed. Delete spike/data/auth to link again.');
    void shutdown(1);
    return;
  }
  if (statusCode === DisconnectReason.connectionReplaced) {
    log('Another session with the same credentials took over. Stop the other instance first.');
    void shutdown(1);
    return;
  }

  // 515 is expected once right after the first QR scan.
  const delayMs = statusCode === DisconnectReason.restartRequired
    ? 0
    : Math.min(30_000, 1_000 * 2 ** reconnectAttempt);
  reconnectAttempt += 1;
  log(`Connection closed (${reason}). Reconnecting in ${String(delayMs / 1000)}s.`);
  setTimeout(() => {
    start().catch(handleFatal);
  }, delayMs);
}

async function start(): Promise<void> {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  pairingRequested = false;

  const current = makeWASocket({
    auth: state,
    logger: baileysLogger,
    // README: a desktop browser profile receives more history on first link.
    browser: Browsers.windows('Desktop'),
    syncFullHistory: config.syncFullHistory,
    // Stay "offline" so the phone keeps getting notifications.
    markOnlineOnConnect: false,
  });
  socket = current;

  current.ev.process(async (events) => {
    for (const name of Object.keys(events)) {
      stats.count('events', name);
    }

    if (events['creds.update']) await saveCreds();
    if (events['connection.update']) handleConnectionUpdate(events['connection.update']);
    if (events['messages.upsert']) handleMessagesUpsert(events['messages.upsert']);
    if (events['messaging-history.set']) handleHistorySet(events['messaging-history.set']);

    for (const [name, payload] of Object.entries(events)) {
      if (name === 'messages.upsert' || name === 'messaging-history.set') continue;
      if (!FIXTURE_EVENTS.has(name)) continue;
      const size = Array.isArray(payload) ? payload.length : 1;
      stats.count('event-items', name, size);
      log(`${name}  items=${String(size)}`);
      saveFixture(name, 'all', payload);
    }
  });
}

async function shutdown(exitCode: number): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  stats.write(SUMMARY_PATH);
  log(`Summary written to ${SUMMARY_PATH}`);
  // end() closes the connection but keeps the device linked. It is not a logout.
  await socket?.end(undefined);
  process.exit(exitCode);
}

function handleFatal(error: unknown): void {
  log(`Fatal: ${error instanceof Error ? error.message : 'unknown error'}`);
  void shutdown(1);
}

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));
setInterval(() => {
  stats.write(SUMMARY_PATH);
}, 60_000).unref();

log(
  `Starting spike. auth=${existsSync(join(AUTH_DIR, 'creds.json')) ? 'saved session' : 'new link'} ` +
    `fullHistory=${String(config.syncFullHistory)} fixtures=${String(config.captureFixtures)}`,
);
start().catch(handleFatal);
