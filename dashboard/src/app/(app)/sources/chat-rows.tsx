import { SourceTag } from '@/components/source-icon';
import { SourcePicture } from '@/components/source-picture';
import type { Chat } from '@/schemas/gateway.schema';
import { ChatWatchButton } from './chat-watch-button';

/** The kind word beside the app icon: group, channel or contact. */
export const KIND_WORDS: Record<string, string> = { group: 'group', channel: 'channel', individual: 'contact' };
export const platformOf = (platform: string) => (platform === 'telegram' ? 'telegram' : 'whatsapp');

/** One source in a list: picture, name and meta, and its button at the right end. */
export const ROW = 'flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft px-4 py-3 last:border-b-0';

/** A chat you are not watching: the app's icon (no picture is kept for it), its name and kind, and Watch. */
export function UnwatchedChatRow({ chat, id }: { chat: Chat; id?: string | undefined }) {
  const name = chat.name ?? 'Unnamed group';
  return (
    <li id={id} className={`${ROW} scroll-mt-4`}>
      <SourcePicture platform={platformOf(chat.platform)} decorative />
      {/* basis-0: Watch stays beside the name at every width; a long name wraps in its own column. */}
      <div className="min-w-0 flex-1 basis-0">
        <p className="font-bold [overflow-wrap:anywhere]">{name}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
          <SourceTag platform={platformOf(chat.platform)} kind={KIND_WORDS[chat.type] ?? chat.type} />
          {chat.matchedWord ? (
            <span className="bg-paper px-1.5 text-ink">
              <span className="sr-only">Its name mentions </span>&ldquo;{chat.matchedWord}&rdquo;
            </span>
          ) : null}
        </p>
      </div>
      <div className="ml-auto">
        <ChatWatchButton id={chat.id} name={name} watched={false} />
      </div>
    </li>
  );
}
