import type { Metadata } from 'next';
import { Noto_Sans_JP } from 'next/font/google';
import { connection } from 'next/server';
import { WebAnalytics } from '@/components/web-analytics';
import './globals.css';

const notoSansJp = Noto_Sans_JP({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  variable: '--font-noto-sans-jp',
  display: 'swap',
});

// Vercel sets the production host; shared links and their preview image use it, on every deployment.
const siteUrl = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? 'job-gateway-one.vercel.app'}`;
const shareTitle = 'Job Gateway';
const shareDescription =
  'Jobs from your WhatsApp and Telegram chats, job sites and alert emails, in one list for your AI agent. Test release for Windows and Mac.';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'Job gateway',
  description: shareDescription,
  robots: { index: false, follow: false },
  // The preview card when the link is shared (X, LinkedIn, WhatsApp, Facebook, Slack and others). The image
  // itself is opengraph-image.png and twitter-image.png in this folder.
  openGraph: { type: 'website', url: '/', siteName: shareTitle, title: shareTitle, description: shareDescription },
  twitter: { card: 'summary_large_image', title: shareTitle, description: shareDescription },
  // Added to an iPhone's Home Screen, the site opens on its own, without Safari's bars (manifest.ts covers the rest).
  appleWebApp: { capable: true, title: shareTitle, statusBarStyle: 'default' },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Every page is rendered per request, so Next.js can put this request's CSP nonce (proxy.ts) on its scripts.
  await connection();
  return (
    <html lang="en" className={notoSansJp.variable}>
      <body>
        {children}
        <WebAnalytics />
      </body>
    </html>
  );
}
