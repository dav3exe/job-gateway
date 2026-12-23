'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ActionResult } from '@/lib/action-result';
import { browserGateway } from '@/lib/gateway-browser';
import { GatewayError } from '@/lib/gateway-core';
import { gatewayKeys } from '@/lib/query-keys';
import type { NoteScope } from '@/schemas/note.schema';

/** The owner's own changes to how they like things done, sent to the gateway. */
export function useNoteActions() {
  const client = useQueryClient();
  return useMemo(() => {
    const run = async (work: () => Promise<unknown>): Promise<ActionResult> => {
      try {
        await work();
        await client.invalidateQueries({ queryKey: gatewayKeys.notes() });
        return { ok: true, message: 'Saved.' };
      } catch (error) {
        return { ok: false, message: error instanceof GatewayError ? error.message : 'That could not be saved. Try again.' };
      }
    };
    return {
      add: (note: { text: string; scope: NoteScope }) => run(() => browserGateway.addNote(note)),
      update: (id: string, note: { text: string; scope: NoteScope }) => run(() => browserGateway.updateNote(id, note)),
      remove: (id: string) => run(() => browserGateway.removeNote(id)),
      restore: (id: string) => run(() => browserGateway.restoreNote(id)),
    };
  }, [client]);
}
