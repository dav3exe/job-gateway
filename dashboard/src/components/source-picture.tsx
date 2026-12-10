'use client';

import { useEffect, useRef, useState } from 'react';
import { SourceIcon, type SourcePlatform } from '@/components/source-icon';
import { emailServiceLogo, type EmailService } from '@/lib/email-service';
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

/** The fields a watched chat carries for its picture (docs/ui-redesign-plan.md, "The data shape", 1). */
export interface PictureChat {
  id: string;
  hasPicture?: boolean;
  pictureUpdatedAt?: string | null;
}

/** The fields a job site carries for its logo. */
export interface PictureSite {
  id: string;
  hasLogo?: boolean;
  logoUpdatedAt?: string | null;
}

interface SourcePictureProps {
  platform: SourcePlatform;
  /** A chat: its picture, when it has one. */
  chat?: PictureChat;
  /** A job site: its logo, when it has one. */
  site?: PictureSite;
  /** An alert inbox: its email service (emailServiceOf), whose bundled logo it shows; the envelope when null. */
  emailService?: EmailService | null;
  /** Empty when the source's name is written beside the picture, as it usually is. */
  alt?: string;
  size?: keyof typeof BOX;
  className?: string;
  /** The fallback icon is hidden from screen readers too, where the app's name is already written beside it. */
  decorative?: boolean;
}

/**
 * The session-checked dashboard address of the picture, or null when there is none. Until the gateway
 * sends the fields they are missing, which means no picture. `v` changes when the picture is refreshed,
 * so the browser does not show an old one from its cache. An inbox's service logo is a bundled file.
 */
function pictureSrc(chat: PictureChat | undefined, site: PictureSite | undefined, emailService: EmailService | null): string | null {
  if (emailService) return emailServiceLogo(emailService);
  if (chat?.hasPicture) return `/pictures/chats/${encodeURIComponent(chat.id)}${chat.pictureUpdatedAt ? `?v=${encodeURIComponent(chat.pictureUpdatedAt)}` : ''}`;
  if (site?.hasLogo) return `/pictures/sources/${encodeURIComponent(site.id)}${site.logoUpdatedAt ? `?v=${encodeURIComponent(site.logoUpdatedAt)}` : ''}`;
  return null;
}

/** A chat's picture, a job site's logo or an inbox's email service logo, falling back to the platform icon. */
export function SourcePicture({ platform, chat, site, emailService = null, alt = '', size = 'md', className, decorative = false }: SourcePictureProps) {
  const src = pictureSrc(chat, site, emailService);
  const ref = useRef<HTMLImageElement>(null);
  // Remembers which address failed, so a new address is tried again without resetting by hand.
  const [failed, setFailed] = useState<string | null>(null);

  // An image that failed before React attached its error handler would otherwise never report it.
  useEffect(() => {
    const image = ref.current;
    if (src && image?.complete && image.naturalWidth === 0) setFailed(src);
  }, [src]);

  if (!src || failed === src) {
    if (size === 'sm') return <SourceIcon platform={platform} className={cn(ICON.sm, className)} decorative={decorative} />;
    return (
      <span className={cn('inline-flex shrink-0 items-center justify-center border border-line bg-paper', BOX[size], className)}>
        <SourceIcon platform={platform} className={ICON[size]} decorative={decorative} />
      </span>
    );
  }

  return (
    // Pictures and site logos come from the owner's own gateway through a session-checked route, not static assets.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(src)}
      // A service logo is a mark on a clear ground, so it sits inside the box on white instead of filling it.
      className={cn('shrink-0 border border-line bg-paper object-cover', emailService && 'bg-white object-contain p-1', BOX[size], className)}
    />
  );
}
