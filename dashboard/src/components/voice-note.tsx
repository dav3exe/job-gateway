'use client';

import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PlayerControls, useAudio } from './audio-player';

/**
 * "Play voice note" expands the card smoothly to show a player; playback continues across pages.
 * The voice note that is loaded in the player shows its player open whenever its page is shown, and
 * the docked player's title links back here (#msg-<id>), scrolling it into view.
 */
export function VoiceNote({
  title,
  messageId,
  seconds,
  inline = false,
  returnHref,
}: {
  title: string;
  messageId: string;
  /** Its length, when the gateway knows it. */
  seconds?: number | null | undefined;
  /** The player shows at once, without "Play voice note" (a voice note bubble in a conversation). */
  inline?: boolean;
  /** Where the docked player's title goes back to; by default the current address plus #msg-<id>. */
  returnHref?: string | undefined;
}) {
  const { track } = useAudio();
  const isLoaded = track?.mediaId === messageId;
  // Open if you opened or closed it yourself; otherwise open exactly when it is the note loaded in the player.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = inline || (chosen ?? isLoaded);
  const box = useRef<HTMLDivElement>(null);
  const anchor = `msg-${messageId}`;

  // Brought here by the docked player's link: scroll this note into view.
  useEffect(() => {
    if (isLoaded && window.location.hash === `#${anchor}`) box.current?.closest('article')?.scrollIntoView({ block: 'center' });
  }, [isLoaded, anchor]);

  // Remember where this note is listed (current page, filters and list page) for the docked player's link.
  const here = returnHref ?? (typeof window === 'undefined' ? undefined : `${window.location.pathname}${window.location.search}#${anchor}`);

  if (inline) {
    return (
      <div ref={box} className={`border p-1.5 ${isLoaded ? 'border-ink' : 'border-line'}`}>
        <PlayerControls track={{ mediaId: messageId, title, href: here }} label="voice note" seconds={seconds} />
      </div>
    );
  }

  return (
    <div ref={box} className="mt-1.5">
      <button type="button" className="inline-flex items-center gap-1 text-xs underline" aria-expanded={open} onClick={() => { setChosen(!open); }}>
        {open ? 'Hide player' : 'Play voice note'}
        <ChevronDown aria-hidden className={`size-3 transition-transform duration-200 ease-out ${open ? 'rotate-180' : ''}`} strokeWidth={1.75} />
      </button>
      <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="overflow-hidden" inert={!open}>
          <div className={`mt-1.5 border p-2 ${isLoaded ? 'border-ink' : 'border-line'}`}>
            <PlayerControls track={{ mediaId: messageId, title, href: here }} label="voice note" seconds={seconds} />
          </div>
        </div>
      </div>
    </div>
  );
}
