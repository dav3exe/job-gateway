'use client';

import type { ReactNode } from 'react';
import type { MailServer } from '@/shared/mail-servers';

/** Text buttons in this section: ink, underlined on hover and keyboard focus. */
const TEXT_BUTTON = 'font-bold text-ink underline-offset-2 hover:underline focus-visible:underline';

interface MailServerSectionProps {
  /** The server the gateway knows for the address (Gmail, Yahoo), or null. */
  known: MailServer | null;
  /** The address is complete, so "not a known provider" can be said. */
  addressReady: boolean;
  /** Whether the server and port fields show. */
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** The server and port fields, shown when open. */
  fields: ReactNode;
}

/**
 * Where the gateway reads the inbox from. Most people never see the fields: for a Gmail or Yahoo address
 * one line says which server is used, with Change to open them. For any other address they show at once,
 * with a note on where to find the server. Agents never set this: it decides where the password goes.
 */
export function MailServerSection({ known, addressReady, open, onOpen, onClose, fields }: MailServerSectionProps) {
  if (!open) {
    return (
      <p className="text-xs text-muted">
        {known ? (
          <>
            Mail server: <span className="num">{known.host}</span>, port <span className="num">{known.port}</span>, set from your {known.provider} address.
          </>
        ) : (
          'Mail server: set from your address once you enter it.'
        )}{' '}
        <button type="button" onClick={onOpen} className={TEXT_BUTTON} aria-label="Change the mail server">
          Change
        </button>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {fields}
      {known ? (
        <p className="text-xs text-muted">
          <button type="button" onClick={onClose} className={TEXT_BUTTON}>
            Use {known.provider}&apos;s server
          </button>{' '}
          (<span className="num">{known.host}</span>, port <span className="num">{known.port}</span>)
        </p>
      ) : addressReady ? (
        <p className="text-xs text-muted">The gateway does not know this provider&apos;s mail server. Your email provider lists its IMAP server; the port is usually 993.</p>
      ) : null}
    </div>
  );
}
