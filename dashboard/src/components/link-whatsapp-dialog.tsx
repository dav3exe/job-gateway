'use client';

import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { browserGateway } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import type { LinkCode } from '@/schemas/gateway.schema';

const POLL_MS = 3_000;

/**
 * Links WhatsApp from the browser: shows the QR code the gateway is waiting for, refreshed every few
 * seconds because WhatsApp replaces it every 20 seconds or so, and says when the link is done.
 */
export function LinkWhatsAppDialog() {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<LinkCode | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    const load = async () => {
      try {
        // Straight from the gateway with this browser's paired secret; it links an account, so it is never cached.
        const next = await browserGateway.linkCode();
        if (stopped) return;
        setCode(next);
        setFailed(false);
        // Linked: nothing more to show, so stop asking. The gateway's data (the setup steps among it) is read
        // again in the browser, which costs the server nothing.
        if (next.status === 'open') {
          stopped = true;
          clearInterval(timer);
          void client.invalidateQueries({ queryKey: gatewayKeys.all });
        }
      } catch {
        if (!stopped) setFailed(true);
      }
    };
    // The timer is made before the first call: load reads it only after its first answer comes back.
    const timer = setInterval(() => void load(), POLL_MS);
    void load();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [open, client]);

  const linked = code?.status === 'open';
  const unlinked = code?.status === 'logged_out';

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="primary">
          Link WhatsApp
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[min(30rem,94vw)]" aria-describedby="link-whatsapp-help">
        <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
          <DialogTitle>Link WhatsApp</DialogTitle>
          <DialogClose asChild>
            <Button type="button" size="icon" aria-label="Close">
              <X aria-hidden className="size-4" strokeWidth={1.5} />
            </Button>
          </DialogClose>
        </div>
        <div className="flex flex-col items-center gap-3 p-5 text-[0.8125rem]">
          <div className="flex size-60 items-center justify-center border border-line-soft bg-white" aria-live="polite">
            {linked ? (
              <p className="px-5 text-center font-bold">WhatsApp is linked.</p>
            ) : code?.svg ? (
              // A data URI that changes every few seconds: next/image has nothing to optimise or cache here.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(code.svg)}`} alt="QR code to link WhatsApp" className="size-full" />
            ) : (
              <p className="px-5 text-center text-muted">{failed ? 'The gateway is not answering. Is it running?' : unlinked ? 'This device was unlinked.' : 'Waiting for a code from WhatsApp…'}</p>
            )}
          </div>
          <div id="link-whatsapp-help" className="flex w-full flex-col gap-1.5">
            {linked ? (
              <p>Done. Choose the groups and channels to watch next, on the Sources page.</p>
            ) : unlinked ? (
              <p className="text-red">WhatsApp removed this device. Restart the gateway to get a new code.</p>
            ) : (
              <>
                <p>On your phone, open WhatsApp, then Settings, Linked devices, Link a device, and point the camera at this code.</p>
                <p className="text-xs text-muted">The code changes about every 20 seconds, and the newest one always shows here. A second WhatsApp number is best, so your own chats stay out of it. The gateway only reads messages. It never sends any.</p>
              </>
            )}
          </div>
          {linked ? (
            <DialogClose asChild>
              <Button type="button" variant="primary" className="self-end">
                Close
              </Button>
            </DialogClose>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
