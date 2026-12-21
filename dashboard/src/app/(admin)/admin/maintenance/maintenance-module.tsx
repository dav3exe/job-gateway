'use client';

import { useState, useTransition } from 'react';
import { Module } from '@/components/module';
import { Switch } from '@/components/ui/switch';
import { setMaintenanceAction } from './actions';

interface MaintenanceModuleProps {
  on: boolean;
  /** MAINTENANCE_MODE is set on the host: it is on whatever the switch says. */
  forced: boolean;
  changedAt: string | null;
}

/**
 * Maintenance mode (lib/maintenance.ts): one switch. On, everyone but admins sees the maintenance page and every API
 * call, gateways' included, is refused; admins keep this page. It takes up to about ten seconds to reach everyone.
 */
export function MaintenanceModule({ on, forced, changedAt }: MaintenanceModuleProps) {
  const [checked, setChecked] = useState(on);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startAction] = useTransition();

  const change = (next: boolean) => {
    setChecked(next);
    setMessage(null);
    startAction(async () => {
      const result = await setMaintenanceAction(next);
      if (result.ok) {
        setChecked(result.on);
        setMessage({ ok: true, text: result.on ? 'Maintenance is on. Everyone but admins sees the maintenance page.' : 'Maintenance is off. The site is open again.' });
      } else {
        setChecked(!next);
        setMessage({ ok: false, text: result.message });
      }
    });
  };

  const changed = changedAt ? new Date(changedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;

  return (
    <Module id="maintenance" title="Maintenance mode" headHidden>
      <div className="flex flex-col gap-3 p-4 text-[0.8125rem]">
        <p className="max-w-[70ch] text-pretty text-muted">
          While an update is half done. On, everyone but admins sees a page saying the site is under maintenance: no sign-up, no downloads, and every API call (gateways and agents too) is refused until you turn it off. You keep this admin page.
        </p>
        <div className="flex items-center gap-3">
          <Switch id="maintenance-switch" checked={checked} disabled={pending} onCheckedChange={change} aria-describedby="maintenance-state" />
          <label htmlFor="maintenance-switch" className="font-bold">
            Site under maintenance
          </label>
        </div>
        <p id="maintenance-state" className="text-muted">
          {checked ? 'On' : 'Off'}
          {changed ? `, changed ${changed}` : ''}. Takes up to about ten seconds to reach everyone.
        </p>
        {forced ? (
          <p className="max-w-[70ch] text-pretty text-red">
            MAINTENANCE_MODE is set in the site&rsquo;s settings on the host, so the site stays under maintenance whatever this switch says. Remove it there and redeploy to let the switch decide.
          </p>
        ) : null}
        {message ? (
          <p role="status" className={message.ok ? 'text-muted' : 'text-red'}>
            {message.text}
          </p>
        ) : null}
      </div>
    </Module>
  );
}
