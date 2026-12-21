import { AppFrame } from '@/components/app-frame';
import { requireAdmin } from '@/lib/session';

/**
 * The admin area, outside the (app) group on purpose: it needs no paired gateway, and with no loading state
 * above it, anyone who is not an admin gets a real 404 before anything of it is sent.
 */
export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { userId } = await requireAdmin();
  return <AppFrame subject={`user:${userId}`}>{children}</AppFrame>;
}
