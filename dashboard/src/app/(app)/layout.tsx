import { Suspense } from 'react';
import { AccountSection } from '@/components/account-section';
import { AppFrame } from '@/components/app-frame';
import { GatewayGate } from '@/components/gateway-provider';
import { RecordGateway } from '@/components/pairing-scope';
import { authMode } from '@/lib/env';
import { requireSession } from '@/lib/session';
import Loading from './loading';

/** Nothing renders until the session is verified (proxy.ts only redirects early). */
export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const subject = await requireSession();
  const accounts = authMode() === 'accounts';
  return (
    <AppFrame subject={subject}>
      <Suspense fallback={<Loading />}>
        <GatewayGate>{children}</GatewayGate>
        {accounts ? <AccountSection /> : null}
        {accounts ? <RecordGateway /> : null}
      </Suspense>
    </AppFrame>
  );
}
