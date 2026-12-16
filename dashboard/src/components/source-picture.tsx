'use client';

import { useEffect, useRef, useState } from 'react';
import { SourceIcon, type SourcePlatform } from '@/components/source-icon';
import { useFileLink } from '@/hooks/use-file-link';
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

/** A chat's picture, a job site's logo or an inbox's email service logo, falling back to the platform icon. */
export function SourcePicture({ platform, chat, site, emailService = null, alt = '', size = 'md', className, decorative = false }: SourcePictureProps) {
  // An inbox's service logo is a bundled file; a chat's picture and a site's logo come from the gateway
  // through a short-lived link (missing fields mean the gateway has no picture). `v` (when the picture was
  // last refreshed) goes on the address, so the browser never shows an older copy from its cache.
  const file = emailService
    ? null
    : chat?.hasPicture
      ? { kind: 'chat-picture' as const, id: chat.id, version: chat.pictureUpdatedAt ?? '' }
      : site?.hasLogo
        ? { kind: 'source-logo' as const, id: site.id, version: site.logoUpdatedAt ?? '' }
        : null;
  const link = useFileLink(file?.kind ?? 'chat-picture', file?.id ?? null);
  const src = emailService ? emailServiceLogo(emailService) : link.url ? `${link.url}${file?.version ? `&v=${encodeURIComponent(file.version)}` : ''}` : null;
  const ref = useRef<HTMLImageElement>(null);
  // Remembers which address failed, so a new address is tried again without resetting by hand.
  const [failed, setFailed] = useState<string | null>(null);

  // An image that failed before React attached its error handler would otherwise never report it.
  useEffect(() => {
    const image = ref.current;
    if (src && image?.complete && image.naturalWidth === 0 && !link.renew()) setFailed(src);
  }, [src, link]);

  if (!src || failed === src || link.failed) {
    if (size === 'sm') return <SourceIcon platform={platform} className={cn(ICON.sm, className)} decorative={decorative} />;
    return (
      <span className={cn('inline-flex shrink-0 items-center justify-center border border-line bg-paper', BOX[size], className)}>
        <SourceIcon platform={platform} className={ICON[size]} decorative={decorative} />
      </span>
    );
  }

  return (
    // Pictures and site logos come from the owner's own gateway through a short-lived link, not static assets.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => {
        // An expired link is renewed (a new address, tried again); a fresh one that fails means no picture.
        if (!link.renew()) setFailed(src);
      }}
      // A service logo is a mark on a clear ground, so it sits inside the box on white instead of filling it.
      className={cn('shrink-0 border border-line bg-paper object-cover', emailService && 'bg-white object-contain p-1', BOX[size], className)}
    />
  );
}
