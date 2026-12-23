import type { Metadata } from 'next';
import { ProfileView } from './profile-view';

export const metadata: Metadata = { title: 'Your profile · Job gateway' };

/** The owner's profile, opened from the icon on Home. It is read in the browser from the gateway (ProfileView). */
export default function ProfilePage() {
  return <ProfileView />;
}
