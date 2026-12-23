'use client';

import { useQuery } from '@tanstack/react-query';
import { AgentInstructionsPanel } from '@/components/agent-instructions-panel';
import { AgentKeyModule } from '@/components/agent-key-module';
import { onOurServer, useDataSource, useGatewayAway, useJobsApi } from '@/components/data-source';
import { Module } from '@/components/module';
import { RetryButton } from '@/components/retry-button';
import { ScrollToHash } from '@/components/scroll-to-hash';
import { SkelLines } from '@/components/skeleton';
import { browserGateway } from '@/lib/gateway-browser';
import { instructionsChoices, openingChoice } from '@/lib/instructions-for';
import { gatewayKeys } from '@/lib/query-keys';
import { NotesModule } from './notes-module';

/** What an agent on our server reads: the general instructions, the websites' and each website's own. */
const HOSTED_TARGETS = /^(general|web$|site:)/;

/** Everything the owner tells their agent: which jobs, who sends, and how they like things done. */
export function InstructionsPage({ asked }: { asked: string | undefined }) {
  const source = useDataSource();
  const hosted = onOurServer(source);
  const away = useGatewayAway();
  return (
    <>
      {hosted && (source === 'hosted' || away) ? <AgentKeyModule away={source === 'copy'} className="scroll-mt-2" /> : null}
      <Editor asked={asked} />
      {source === 'gateway' ? <NotesModule /> : null}
    </>
  );
}

function Editor({ asked }: { asked: string | undefined }) {
  const api = useJobsApi();
  const source = useDataSource();
  const hosted = onOurServer(source);
  const instructions = useQuery({ queryKey: gatewayKeys.instructions(), queryFn: () => api.instructions() });
  // A list that does not load leaves its choices out; the editor says so when the address asked for one of them.
  const sites = useQuery({ queryKey: gatewayKeys.jobSites(), queryFn: () => api.jobSites().catch(() => null) });
  const watched = useQuery({ queryKey: gatewayKeys.watchedChats(), queryFn: () => browserGateway.watchedChats().catch(() => null), enabled: !hosted });
  const inboxes = useQuery({ queryKey: gatewayKeys.emailInboxes(), queryFn: () => browserGateway.emailInboxes().catch(() => null), enabled: !hosted });

  if (instructions.isError) {
    return (
      <Module id="instructions" title="What you want" className="scroll-mt-2">
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-4 text-[0.8125rem] text-muted">
          <p>Your instructions could not be loaded.</p>
          <RetryButton onRetry={() => instructions.refetch()} />
        </div>
      </Module>
    );
  }
  if (instructions.isPending || sites.isPending || (!hosted && (watched.isPending || inboxes.isPending))) {
    return (
      <Module title="What you want">
        <div className="p-5">
          <SkelLines lines={5} />
        </div>
      </Module>
    );
  }
  const all = instructionsChoices(instructions.data, watched.data?.items ?? [], sites.data?.items ?? [], inboxes.data?.items ?? []);
  const choices = hosted ? all.filter((choice) => HOSTED_TARGETS.test(choice.value)) : all;
  const failed = { site: sites.data === null, chat: !hosted && watched.data === null, inbox: !hosted && inboxes.data === null };
  return (
    <>
      {/* On a gateway's copy, sending without asking is turned on for everything only on the gateway. */}
      <AgentInstructionsPanel choices={choices} {...openingChoice(asked, choices, failed)} canSpeak={!hosted} canSendAll={source !== 'copy'} className="scroll-mt-2" />
      <ScrollToHash />
    </>
  );
}
