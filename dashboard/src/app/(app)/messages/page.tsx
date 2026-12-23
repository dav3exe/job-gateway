import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MessagesLoading } from './messages-view';
import { MessagesPageContent } from './messages-page';

export const metadata: Metadata = { title: 'Messages · Job gateway' };

/** The address is read in the browser too, so a switcher never waits for the server; the chats and messages are read in the browser (MessagesView). */
export default function MessagesPage() {
  return (
    <Suspense fallback={<MessagesLoading />}>
      <MessagesPageContent />
    </Suspense>
  );
}
