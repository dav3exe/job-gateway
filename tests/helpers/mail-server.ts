import { createServer, type Server, type Socket } from 'node:net';

/**
 * A small mail server (IMAP) on this computer, so the real mail library can be tested without a real inbox. It knows
 * what the gateway uses: sign in, list folders, open one read only, search, and fetch. It records every command, so
 * a test can say what was asked for and what never was.
 */
export interface TestMail {
  from: string;
  name?: string;
  subject: string;
  text: string;
  at: Date;
  /** Sent to a list: adds List-Unsubscribe. */
  bulk?: boolean;
  messageId?: string;
}

type Token = string | Token[];
type Stored = TestMail & { uid: number };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (value: number) => String(value).padStart(2, '0');
const internalDate = (at: Date) =>
  `${pad(at.getUTCDate())}-${MONTHS[at.getUTCMonth()] ?? ''}-${String(at.getUTCFullYear())} ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())} +0000`;
const quoted = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`;

/** Splits a command into words, quoted strings and lists. Literals were already put in as quoted strings. */
function parse(line: string): Token[] {
  const root: Token[] = [];
  const stack: Token[][] = [root];
  for (const [part] of line.matchAll(/"(?:[^"\\]|\\.)*"|\(|\)|[^\s()"]+/g)) {
    const top = stack.at(-1) ?? root;
    if (part === '(') {
      const list: Token[] = [];
      top.push(list);
      stack.push(list);
    } else if (part === ')') stack.pop();
    else top.push(part.startsWith('"') ? part.slice(1, -1).replace(/\\(.)/g, '$1') : part);
  }
  return root;
}

const inSet = (set: string, uid: number) =>
  set.split(',').some((part) => {
    const [from = '', to = from] = part.split(':');
    return uid >= Number(from) && (to === '*' || uid <= Number(to));
  });

/** One search key and what it needs, off the front of the list. */
function takeKey(tokens: Token[]): (mail: Stored) => boolean {
  const key = tokens.shift();
  if (Array.isArray(key)) return takeAll([...key]);
  const value = () => String(tokens.shift()).toLowerCase();
  switch (key?.toUpperCase()) {
    case 'OR': {
      const [one, two] = [takeKey(tokens), takeKey(tokens)];
      return (mail) => one(mail) || two(mail);
    }
    case 'FROM': {
      const wanted = value();
      return (mail) => `${mail.name ?? ''} <${mail.from}>`.toLowerCase().includes(wanted);
    }
    case 'SUBJECT': {
      const wanted = value();
      return (mail) => mail.subject.toLowerCase().includes(wanted);
    }
    case 'TEXT': {
      const wanted = value();
      return (mail) => source(mail).toLowerCase().includes(wanted);
    }
    case 'UID': {
      const set = value();
      return (mail) => inSet(set, mail.uid);
    }
    case 'SINCE': {
      const day = Date.parse(`${value()} UTC`);
      return (mail) => mail.at.getTime() >= day;
    }
    default:
      throw new Error(`The test mail server does not know the search key ${String(key)}`);
  }
}

function takeAll(tokens: Token[]): (mail: Stored) => boolean {
  const keys: ((mail: Stored) => boolean)[] = [];
  while (tokens.length > 0) keys.push(takeKey(tokens));
  return (mail) => keys.every((matches) => matches(mail));
}

const messageId = (mail: Stored) => mail.messageId ?? `<${String(mail.uid)}.${String(mail.at.getTime())}@test.invalid>`;
function source(mail: Stored): string {
  return [
    `From: ${quoted(mail.name ?? '')} <${mail.from}>`,
    'To: owner@example.com',
    `Subject: ${mail.subject}`,
    `Date: ${mail.at.toUTCString()}`,
    `Message-ID: ${messageId(mail)}`,
    ...(mail.bulk ? ['List-Unsubscribe: <https://lists.example.com/leave>'] : []),
    'Content-Type: text/plain; charset=utf-8',
    '',
    mail.text,
  ].join('\r\n');
}

export class TestMailServer {
  readonly commands: string[] = [];
  private readonly folders = new Map<string, Stored[]>([
    ['INBOX', []],
    ['Junk', []],
    ['Archive', []],
  ]);
  private server: Server | undefined;
  private readonly sockets = new Set<Socket>();
  /** Refuses the sign-in, as a mail server does for a wrong app password. */
  refuseLogin = false;
  /** The UIDVALIDITY every folder answers with. */
  private uidValidity = 7;

  add(mail: TestMail, folder = 'INBOX'): void {
    const mails = this.folders.get(folder) ?? [];
    mails.push({ ...mail, uid: mails.length + 1 });
    this.folders.set(folder, mails);
  }

  /** Empties a folder under a new UIDVALIDITY, as a provider does when it rebuilds a mailbox: uids start at 1 again. */
  rebuild(folder = 'INBOX'): void {
    this.folders.set(folder, []);
    this.uidValidity += 1;
  }

  /** The uids whose whole email was downloaded, by folder. */
  get opened(): string[] {
    return this.commands.flatMap((command) => /^(\S+)> UID FETCH (\S+) .*BODY\.PEEK\[\]/i.exec(command)?.slice(1, 3).join(':') ?? []);
  }

  async start(): Promise<number> {
    const server = createServer((socket) => {
      this.sockets.add(socket);
      this.talk(socket);
    });
    this.server = server;
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('The test mail server has no port.');
    return address.port;
  }

  async stop(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    const server = this.server;
    if (server) await new Promise((resolve) => server.close(resolve));
  }

  private talk(socket: Socket): void {
    let buffer = '';
    let line = '';
    let folder = '';
    const say = (text: string): void => {
      socket.write(Buffer.from(`${text}\r\n`, 'utf8'));
    };
    socket.on('error', () => undefined);
    socket.on('data', (data) => {
      buffer += data.toString('latin1');
      for (;;) {
        const end = buffer.indexOf('\r\n');
        if (end < 0) return;
        const part = buffer.slice(0, end);
        const literal = /\{(\d+)\+?\}$/.exec(part);
        if (literal) {
          // The client waits for "+" before it sends the rest.
          const size = Number(literal[1]);
          if (buffer.length < end + 2 + size) {
            if (!buffer.slice(end + 2)) say('+ go on');
            return;
          }
          const value = Buffer.from(buffer.slice(end + 2, end + 2 + size), 'latin1').toString('utf8');
          line += part.slice(0, literal.index) + quoted(value);
          buffer = buffer.slice(end + 2 + size);
          continue;
        }
        buffer = buffer.slice(end + 2);
        const [, tag = '', command = ''] = /^(\S+) (.*)$/.exec(line + part) ?? [];
        line = '';
        const name = command.split(' ')[0]?.toUpperCase() ?? '';
        this.commands.push(`${folder}> ${name === 'LOGIN' || name === 'AUTHENTICATE' ? name : command}`);
        folder = this.answer(name, command, folder, tag, say);
        if (name === 'LOGOUT') socket.end();
      }
    });
    say('* OK [CAPABILITY IMAP4rev1 SPECIAL-USE] Test mail server');
  }

  private answer(name: string, command: string, folder: string, tag: string, say: (text: string) => void): string {
    const mails = this.folders.get(folder) ?? [];
    if (name === 'LOGIN' && this.refuseLogin) say(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials`);
    else if (name === 'CAPABILITY') {
      say('* CAPABILITY IMAP4rev1 SPECIAL-USE');
      say(`${tag} OK done`);
    } else if (name === 'LIST') {
      if (command.endsWith('""')) say('* LIST (\\Noselect) "/" ""');
      else for (const path of this.folders.keys()) say(`* LIST (\\HasNoChildren${path === 'Junk' ? ' \\Junk' : ''}) "/" ${path}`);
      say(`${tag} OK done`);
    } else if (name === 'EXAMINE' || name === 'SELECT') {
      const next = String(parse(command)[1]);
      say(`* ${String(this.folders.get(next)?.length ?? 0)} EXISTS`);
      say(`* OK [UIDVALIDITY ${String(this.uidValidity)}] ok`);
      say(`${tag} OK [${name === 'EXAMINE' ? 'READ-ONLY' : 'READ-WRITE'}] done`);
      return next;
    } else if (/^UID SEARCH/i.test(command)) {
      const keys = parse(command).slice(2);
      if (String(keys[0]).toUpperCase() === 'CHARSET') keys.splice(0, 2);
      const matches = takeAll(keys);
      say(`* SEARCH ${mails.filter(matches).map((mail) => mail.uid).join(' ')}`.trimEnd());
      say(`${tag} OK done`);
    } else if (/^UID FETCH/i.test(command)) {
      const [, , set = ''] = command.split(' ');
      mails.forEach((mail, at) => {
        if (!inSet(set, mail.uid)) return;
        const items = [`UID ${String(mail.uid)}`];
        const address = `((${quoted(mail.name ?? '')} NIL ${quoted(mail.from.split('@')[0] ?? '')} ${quoted(mail.from.split('@')[1] ?? '')}))`;
        if (/ENVELOPE/i.test(command)) items.push(`ENVELOPE (${quoted(mail.at.toUTCString())} ${quoted(mail.subject)} ${address} ${address} ${address} NIL NIL NIL NIL ${quoted(messageId(mail))})`);
        if (/INTERNALDATE/i.test(command)) items.push(`INTERNALDATE ${quoted(internalDate(mail.at))}`);
        if (/HEADER\.FIELDS/i.test(command)) {
          const headers = mail.bulk ? 'List-Unsubscribe: <https://lists.example.com/leave>\r\n\r\n' : '\r\n';
          items.push(`BODY[HEADER.FIELDS (LIST-UNSUBSCRIBE)] {${String(headers.length)}}\r\n${headers}`);
        }
        if (/BODY\.PEEK\[\]/i.test(command)) {
          const whole = source(mail);
          items.push(`BODY[]<0> {${String(Buffer.byteLength(whole))}}\r\n${whole}`);
        }
        say(`* ${String(at + 1)} FETCH (${items.join(' ')})`);
      });
      say(`${tag} OK done`);
    } else if (name === 'LOGOUT') {
      say('* BYE');
      say(`${tag} OK done`);
    } else if (['LOGIN', 'NOOP', 'ID', 'ENABLE', 'CLOSE', 'UNSELECT', 'CHECK'].includes(name)) say(`${tag} OK done`);
    else say(`${tag} BAD unknown command`);
    return folder;
  }
}
