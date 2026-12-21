'use client';

import { useAccounts, useDataSource } from '@/components/data-source';
import { GetStartedChecklist } from '@/components/get-started-checklist';
import { PageHeader } from '@/components/page-header';
import { SavedGateways } from '@/components/saved-gateways';

/**
 * Shown instead of a page that needs the gateway until this browser is paired with it. `title` and `intro` say why,
 * for an account without one; otherwise the account's own gateways show, with when each was last seen. The steps are
 * the front door's checklist, with signing up already done on the hosted dashboard.
 */
export function ConnectGateway({ title = 'Connect this browser', intro }: { title?: string; intro?: string }) {
  const accounts = useAccounts();
  // A phone, or a browser not paired yet, that reads the copy already: pairing is only for the rest.
  const copy = useDataSource() === 'copy';
  return (
    <div className="page-shell is-narrow flex flex-col">
      <PageHeader title={title}>
        <p>
          {intro ??
            (copy
              ? 'You are reading the website jobs your gateway copied to your account. To see your chats and alert emails too, open this page on the computer that runs the app and connect the browser there.'
              : accounts
                ? 'Install the desktop app to add jobs from your chats and job alert emails. Your agent can already search job websites for you.'
                : 'The dashboard reads your jobs and chats straight from the Job Gateway app on this computer. Install it if you have not yet, then connect this browser once.')}
        </p>
      </PageHeader>
      {accounts && !intro ? <SavedGateways /> : null}
      <GetStartedChecklist signUp={accounts ? 'done' : null} />
    </div>
  );
}
