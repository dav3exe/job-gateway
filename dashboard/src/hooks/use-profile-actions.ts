'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ActionResult } from '@/lib/action-result';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { gatewayKeys } from '@/lib/query-keys';
import type { DocumentKind, Profile, ProfileData } from '@/schemas/profile.schema';

/** Changes to the profile, sent to the gateway. The setup step and the reminder on Home follow it, so they are read again. */
export function useProfileActions() {
  const client = useQueryClient();
  return useMemo(() => {
    const run = async (work: () => Promise<Profile>, message: string): Promise<ActionResult> => {
      try {
        client.setQueryData(gatewayKeys.profile(), await work());
        void client.invalidateQueries({ queryKey: gatewayKeys.onboarding() });
        void client.invalidateQueries({ queryKey: gatewayKeys.profileChanges() });
        return { ok: true, message };
      } catch (error) {
        return { ok: false, message: error instanceof GatewayError ? error.message : 'That could not be saved. Try again.' };
      }
    };
    return {
      save: (changes: Partial<ProfileData>) => run(() => browserGateway.updateProfile(changes), 'Saved.'),
      confirm: () => run(() => browserGateway.checkProfile(), 'Your profile is done. Your agents will use it from now on.'),
      undo: (id: string) => run(() => browserGateway.undoProfileChange(id), 'Changed back.'),
      addDocument: (kind: DocumentKind, file: File) => run(() => browserGateway.addProfileDocument(kind, file), `Added ${file.name}.`),
      makeMainCv: (id: string) => run(() => browserGateway.makeMainCv(id), 'This is now your main CV.'),
      removeDocument: (id: string) => run(() => browserGateway.removeProfileDocument(id), 'Removed.'),
    };
  }, [client]);
}
