import type { Metadata } from 'next';
import { Noto_Sans_JP } from 'next/font/google';
import { connection } from 'next/server';
import './globals.css';

const notoSansJp = Noto_Sans_JP({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  variable: '--font-noto-sans-jp',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Job gateway',
  description: 'Local dashboard for WhatsApp job posts.',
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Every page is rendered per request, so Next.js can put this request's CSP nonce (proxy.ts) on its scripts.
  await connection();
  return (
    <html lang="en" className={notoSansJp.variable}>
      <body>{children}</body>
    </html>
  );
}
