'use client';

import { useEffect, useRef, useState } from 'react';
import { SourceIcon, type SourcePlatform } from '@/components/source-icon';
import { cn } from '@/lib/utils';

const BOX = {
  /** 16 px: inline in a meta line, where today's bare icon sits. */
  sm: 'size-4',
  /** 32 px: a row in a list of chats or sites. */
  md: 'size-8',
  /** 40 px: the head of a selected chat. */
  lg: 'size-10',
} as const;

const ICON = { sm: 'size-3.5', md: 'size-4', lg: 'size-5' } as const;

interface SourcePictureProps {
  platform: SourcePlatform;
  /**
   * The chat's picture or the site's logo, from a dashboard route that checks the session.
   * Absent, empty or failing to load, the platform icon is shown instead.
   */
  src?: string | null;
  /** Empty when the source's name is written beside the picture, as it usually is. */
  alt?: string;
  size?: keyof typeof BOX;
  className?: string;
}

/** A chat's picture or a job site's logo, falling back to the platform icon. */
export function SourcePicture({ platform, src, alt = '', size = 'md', className }: SourcePictureProps) {
  const ref = useRef<HTMLImageElement>(null);
  // Remembers which address failed, so a new address is tried again without resetting by hand.
  const [failed, setFailed] = useState<string | null>(null);

  // An image that failed before React attached its error handler would otherwise never report it.
  useEffect(() => {
    const image = ref.current;
    if (src && image?.complete && image.naturalWidth === 0) setFailed(src);
  }, [src]);

  if (!src || failed === src) {
    if (size === 'sm') return <SourceIcon platform={platform} className={cn(ICON.sm, className)} />;
    return (
      <span className={cn('inline-flex shrink-0 items-center justify-center border border-line bg-paper', BOX[size], className)}>
        <SourceIcon platform={platform} className={ICON[size]} />
      </span>
    );
  }

  return (
    // The picture comes from the owner's own gateway through a session-checked route, not a static asset.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(src)}
      className={cn('shrink-0 border border-line bg-paper object-cover', BOX[size], className)}
    />
  );
}
