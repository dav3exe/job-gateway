'use client';

import { Pause, Play, X } from 'lucide-react';
import Link from 'next/link';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { browserGateway } from '@/lib/gateway-browser';

interface Track {
  /** The voice note's message id: its file comes from the gateway through a short-lived link. */
  mediaId: string;
  title: string;
  /** Where the voice note is listed (page, filters and list page) plus its anchor, to go back to it. */
  href?: string | undefined;
}

interface AudioState {
  track: Track | null;
  playing: boolean;
  time: number;
  duration: number;
  /** The current note could not be loaded (deleted, or the gateway stopped). */
  loadError: boolean;
  /** Starts this track (or resumes it when it is already loaded). */
  play: (track: Track) => void;
  pause: () => void;
  seek: (seconds: number) => void;
  /** Stops and unloads the current track. */
  stop: () => void;
}

const AudioContext = createContext<AudioState | null>(null);

export function formatSeconds(total: number): string {
  if (!Number.isFinite(total) || total < 0) return '0:00';
  const minutes = Math.floor(total / 60);
  const seconds = Math.floor(total % 60);
  return `${String(minutes)}:${String(seconds).padStart(2, '0')}`;
}

/**
 * One audio element for the whole signed-in app. It lives in the shared layout, which stays mounted
 * between pages, so a voice note keeps playing while you move around until you pause or stop it.
 */
export function AudioPlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [track, setTrack] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  /** Whether the note was playing, read in the error handler (the element is paused by then). */
  const playingRef = useRef(false);

  /** The track whose link is loaded in the element, so a renewed link is not mistaken for a new track. */
  const loaded = useRef<string | null>(null);
  /** When the current link was fetched: a failure soon after is the file itself, not an expired link. */
  const linkAt = useRef(0);
  const [loadError, setLoadError] = useState(false);

  /** Gets a fresh link (they last 60 seconds) and loads it, resuming at `at`. */
  const load = useCallback(async (mediaId: string, at: number, resume: boolean) => {
    const element = audio.current;
    if (!element) return;
    const url = await browserGateway.fileLink('message-media', mediaId).catch(() => null);
    if (loaded.current !== mediaId) return; // another note was chosen meanwhile
    if (!url) {
      setLoadError(true);
      setPlaying(false);
      return;
    }
    linkAt.current = Date.now();
    element.src = url;
    if (at > 0) element.currentTime = at;
    if (resume) {
      void element.play().catch(() => {
        setPlaying(false);
      });
    }
  }, []);

  const play = useCallback(
    (next: Track) => {
      const element = audio.current;
      if (!element) return;
      setTrack(next);
      setLoadError(false);
      if (loaded.current !== next.mediaId) {
        loaded.current = next.mediaId;
        element.pause();
        setTime(0);
        setDuration(0);
        void load(next.mediaId, 0, true);
        return;
      }
      void element.play().catch(() => {
        setPlaying(false);
      });
    },
    [load],
  );

  /**
   * The link expired while the note was paused or still loading (the browser asks for more of the file as it
   * plays or seeks): get a new one and carry on from the same place. A fresh link that fails is a real error.
   */
  const onError = useCallback(() => {
    const element = audio.current;
    const mediaId = loaded.current;
    if (!element || !mediaId) return;
    if (Date.now() - linkAt.current < 5_000) {
      setLoadError(true);
      setPlaying(false);
      return;
    }
    linkAt.current = Date.now();
    void load(mediaId, element.currentTime, !element.paused || playingRef.current);
  }, [load]);
  const pause = useCallback(() => {
    audio.current?.pause();
  }, []);
  const seek = useCallback((seconds: number) => {
    if (audio.current) audio.current.currentTime = seconds;
  }, []);
  const stop = useCallback(() => {
    const element = audio.current;
    if (element) {
      element.pause();
      element.removeAttribute('src');
      element.load();
    }
    loaded.current = null;
    setLoadError(false);
    setTrack(null);
    setPlaying(false);
    setTime(0);
  }, []);

  const value = useMemo(() => ({ track, playing, time, duration, loadError, play, pause, seek, stop }), [track, playing, time, duration, loadError, play, pause, seek, stop]);

  return (
    <AudioContext.Provider value={value}>
      {children}
      <audio
        ref={audio}
        preload="metadata"
        onPlay={() => { playingRef.current = true; setPlaying(true); }}
        onPause={() => { if (!audio.current?.error) playingRef.current = false; setPlaying(false); }}
        onEnded={() => { playingRef.current = false; setPlaying(false); }}
        onError={onError}
        onTimeUpdate={(event) => { setTime(event.currentTarget.currentTime); }}
        onLoadedMetadata={(event) => { setDuration(event.currentTarget.duration); }}
        className="hidden"
      />
      <DockedPlayer />
    </AudioContext.Provider>
  );
}

export function useAudio(): AudioState {
  const state = useContext(AudioContext);
  if (!state) throw new Error('useAudio must be used inside AudioPlayerProvider');
  return state;
}

/**
 * Play or pause, a seek bar and the times, in the dashboard's ink-and-hairline style. `seconds` is the
 * note's length when the gateway knows it, shown before the note is loaded instead of 0:00.
 */
export function PlayerControls({ track, label, seconds }: { track: Track; label: string; seconds?: number | null | undefined }) {
  const { track: current, playing, time, duration, loadError, play, pause, seek } = useAudio();
  const isThis = current?.mediaId === track.mediaId;
  const thisPlaying = isThis && playing;
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        size="icon"
        aria-label={thisPlaying ? `Pause ${label}` : `Play ${label}`}
        onClick={() => { if (thisPlaying) pause(); else play(track); }}
      >
        {thisPlaying ? <Pause aria-hidden className="size-4" strokeWidth={1.75} /> : <Play aria-hidden className="size-4" strokeWidth={1.75} />}
      </Button>
      <input
        type="range"
        min={0}
        max={isThis && duration > 0 ? duration : 0}
        step={0.1}
        value={isThis ? time : 0}
        disabled={!isThis || duration === 0}
        onChange={(event) => { seek(Number(event.target.value)); }}
        aria-label={`Position in ${label}`}
        className="h-1 min-w-0 flex-1 cursor-pointer accent-red disabled:cursor-default"
      />
      {isThis && loadError ? (
        <span role="status" className="shrink-0 text-xs text-red">
          Could not load
        </span>
      ) : null}
      <span className="num shrink-0 text-xs text-muted">
        {formatSeconds(isThis ? time : 0)} / {formatSeconds(isThis && duration > 0 ? duration : (seconds ?? 0))}
      </span>
    </div>
  );
}

/** A slim bar at the bottom of every page while a voice note is loaded, so it can be paused or stopped anywhere. */
function DockedPlayer() {
  const { track, stop } = useAudio();
  if (!track) return null;
  return (
    <div role="region" aria-label="Now playing" className="fixed inset-x-0 bottom-0 z-20 border-t border-ink bg-white px-3 py-2">
      <div className="mx-auto flex max-w-4xl items-center gap-3">
        {track.href ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Link href={track.href} className="max-w-[9rem] truncate text-xs font-bold underline sm:max-w-[14rem]">
                {track.title}
              </Link>
            </TooltipTrigger>
            <TooltipContent>Go to this voice note</TooltipContent>
          </Tooltip>
        ) : (
          <span className="max-w-[9rem] truncate text-xs font-bold sm:max-w-[14rem]">{track.title}</span>
        )}
        <div className="min-w-0 flex-1">
          <PlayerControls track={track} label={track.title} />
        </div>
        <Button type="button" size="icon" aria-label="Stop and close the player" onClick={stop}>
          <X aria-hidden className="size-4" strokeWidth={1.75} />
        </Button>
      </div>
    </div>
  );
}
