'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { browserGateway } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import type { RetentionStatus } from '@/schemas/retention.schema';

/**
 * How long messages are kept: the saved setting, what a newly chosen window would delete, and the two actions
 * (save, clean now). `chosen` is the window the owner has picked but not saved yet (null when nothing is picked).
 * A gateway older than this setting answers 404; `status` is then null and the card says to update it.
 */
export function useRetention(chosen: number | null) {
  const queryClient = useQueryClient();
  const statusQuery = useQuery({
    queryKey: gatewayKeys.retention(),
    queryFn: () => browserGateway.retention().catch((error: unknown) => (isMissingRoute(error) ? null : Promise.reject(error))),
    // While a clean-up runs (started by the schedule, or elsewhere), look again until it is done.
    refetchInterval: (query) => (query.state.data?.running ? 3_000 : false),
  });
  const saved = statusQuery.data ?? null;
  const needsPreview = saved !== null && chosen !== null && chosen !== saved.days && chosen > 0;
  const previewQuery = useQuery({
    queryKey: gatewayKeys.retentionPreview(chosen ?? 0),
    queryFn: () => browserGateway.retentionPreview(chosen ?? 0),
    enabled: needsPreview,
  });

  /** Deleting messages changes jobs, chats and search results too, so everything read from the gateway is refreshed. */
  const settle = async (status: RetentionStatus) => {
    queryClient.setQueryData(gatewayKeys.retention(), status);
    await queryClient.invalidateQueries({ queryKey: gatewayKeys.all });
  };
  const save = useMutation({ mutationFn: (days: number) => browserGateway.setRetention(days), onSuccess: settle });
  const cleanNow = useMutation({ mutationFn: () => browserGateway.cleanMessagesNow(), onSuccess: settle });

  return { statusQuery, saved, preview: needsPreview ? previewQuery : null, save, cleanNow };
}

function isMissingRoute(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'status' in error && error.status === 404;
}
