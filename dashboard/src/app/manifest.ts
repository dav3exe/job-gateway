import type { MetadataRoute } from 'next';

/**
 * Lets the site be added to a phone's home screen as a web app (docs/plans/mobile.md, M1-5). On an iPhone that is
 * what allows notifications at all. Served at /manifest.webmanifest, outside the sign-in check (proxy.ts).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Job Gateway',
    short_name: 'Job Gateway',
    description: 'Your job leads, your agent’s drafts and approvals, in one place.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f7f8fa',
    theme_color: '#ffffff',
    icons: [
      { src: '/app-icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/app-icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/app-icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
