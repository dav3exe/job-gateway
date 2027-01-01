'use client';

import { FileText } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatFull } from '@/lib/format';
import { takesOutcome } from '@/lib/job-history';
import { applyRoute, contactHref, foundIn, jobCompany, jobLocation, jobTitle, safeHref } from '@/lib/job-view';
import { draftClosed } from '@/lib/draft-closed';
import type { Job, Reply } from '@/schemas/gateway.schema';
import { DraftPanel } from './draft-panel';
import { ExpandableText } from './expandable-text';
import { JobActions } from './job-actions';
import { JobHistory, useJobHistory } from './job-history';
import { JobOutcomePanel } from './job-outcome';
import { JobReply } from './job-reply';
import { ImagePreview, MediaLink } from './message-media';
import { SentApplicationLink } from './sent-application';
import { SourceIcon } from './source-icon';
import { VoiceNote } from './voice-note';

/** One fact: a small muted label over its value. */
function Fact({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** The link a job is acted on: its page, the address to write to, or a lead's contact. Nothing when none is known. */
function MainLinks({ job }: { job: Job }) {
  const route = applyRoute(job);
  const page = route.kind === 'link' ? safeHref(route.value) : null;
  const contact = job.contact ? contactHref(job.contact) : null;
  const link = 'inline-flex min-h-8 min-w-0 items-center text-xs font-medium underline [overflow-wrap:anywhere]';
  return (
    <>
      {page ? <a href={page} target="_blank" rel="noreferrer noopener" className={link}>{job.kind === 'opportunity' ? 'Open their page' : 'Open the job page'}</a> : null}
      {route.kind === 'email' ? <a href={`mailto:${route.value}`} className={link}>Email {route.value}</a> : null}
      {contact ? <a href={contact} target="_blank" rel="noreferrer noopener" className={link}>Contact {job.contact}</a> : null}
    </>
  );
}

/** The post as it was found: its text, what was read from its flyer, and its picture, voice note or document. */
function Post({ job }: { job: Job }) {
  const media = job.post.mediaUrl && job.post.messageId ? job.post.messageId : null;
  return (
    <div className="flex flex-col gap-3">
      {job.post.text ? <ExpandableText lines={8} className="max-w-[70ch] text-[0.8125rem] leading-relaxed [overflow-wrap:anywhere]">{job.post.text}</ExpandableText> : null}

      {job.post.ocrText ? (
        <div className="bg-paper p-2">
          <p className="text-[0.6875rem] font-bold text-muted">Read from the flyer. May contain errors.</p>
          <ExpandableText lines={6} className="mt-1 text-[0.8125rem] leading-relaxed [overflow-wrap:anywhere]">{job.post.ocrText}</ExpandableText>
        </div>
      ) : null}

      {media && job.post.type === 'image' ? <ImagePreview mediaId={media} alt="Job flyer as posted" buttonLabel="Open the original flyer" /> : null}
      {media && job.post.type === 'audio' && job.post.messageId ? (
        // The docked player links back to #msg-<id> and scrolls the enclosing article into view.
        <article id={`msg-${job.post.messageId}`} aria-label="Voice note" className="scroll-mt-2">
          <VoiceNote title={`Voice note · ${foundIn(job)}`} messageId={job.post.messageId} />
        </article>
      ) : null}
      {media && job.post.type === 'document' ? (
        <MediaLink mediaId={media}>
          <FileText aria-hidden className="size-4" strokeWidth={1.5} />
          Open the original document
        </MediaLink>
      ) : null}

      {job.post.deletedAt ? <p className="text-xs font-bold text-red">The poster deleted this message.</p> : null}
    </div>
  );
}

/** Everything else known about the job, for when it is needed. */
function Details({ job }: { job: Job }) {
  const route = applyRoute(job);
  const deadline = typeof job.extracted?.deadline === 'string' ? job.extracted.deadline : null;
  return (
    <dl className="grid grid-cols-1 gap-x-5 gap-y-3 text-[0.8125rem] sm:grid-cols-2">
      {job.kind === 'opportunity' ? <Fact label="Contact">{job.contact ?? <span className="text-muted">Not found yet</span>}</Fact> : null}
      {job.kind === 'job' || route.kind !== 'none' ? <Fact label={job.kind === 'opportunity' ? 'Link' : 'Apply via'}>{route.value}</Fact> : null}
      {job.kind === 'job' || deadline ? <Fact label="Deadline">{deadline ?? <span className="text-muted">Not stated</span>}</Fact> : null}
      <Fact label="Found in">
        <span className="flex items-center gap-1.5">
          <SourceIcon platform={job.post.platform} />
          <span className="min-w-0">{foundIn(job)}</span>
        </span>
      </Fact>
      <Fact label="Found on">
        <span className="num">{formatFull(job.createdAt)}</span>
      </Fact>
      <Fact label="Posted on">
        <span className="num">{formatFull(job.post.sentAt)}</span>
      </Fact>
      <Fact label="Messages to employers">{job.effectiveSendPolicy === 'send' ? 'Your agent can send them without asking you' : 'Your agent writes them for you to approve'}</Fact>
      <Fact label="Note from your agent" wide>{job.note ?? <span className="text-muted">No note yet</span>}</Fact>
    </dl>
  );
}

/**
 * One job, with only what the owner acts on showing: what and where, the decision (buttons while it is open, Change
 * status once made), how the application went, and a draft waiting for them. The post, history and details are tabs,
 * one at a time (Tolu, 22 Dec 2026). Give it a key per job, so each job opens on its post.
 */
export function JobDetail({ job, reply }: { job: Job; reply?: Reply | undefined }) {
  const place = [jobCompany(job), jobLocation(job)].filter(Boolean).join(', ');
  const closed = draftClosed(job);
  const draftWaiting = !closed && (job.draft?.status === 'pending' || job.draft?.status === 'changes_requested');
  // Approving does not move the red button to Shortlist: a second click there would do something else.
  const draftOpen = draftWaiting || (!closed && job.draft?.status === 'approved');
  const duplicate = job.status === 'duplicate';
  const decided = !duplicate && job.status !== 'new' && job.status !== 'shortlisted';
  // Open while there is a decision to make, and it stays open after a click, so what was just pressed can be seen.
  const [choosing, setChoosing] = useState(!decided);
  // Once something was decided: before that its only step is being found, which Details already says.
  const hasHistory = job.outcome !== undefined && (decided || job.status === 'shortlisted');
  const steps = useJobHistory(job.id, hasHistory).data?.items.length;
  const actionsId = useId();

  return (
    <div className="flex flex-col gap-6 p-5">
      <div className="flex flex-col gap-1.5">
        <h3 className="text-[1.375rem] leading-tight font-bold tracking-[-0.015em] [overflow-wrap:anywhere]">{jobTitle(job)}</h3>
        {place ? <p className="text-[0.8125rem] text-muted">{place}</p> : null}
        <div className="flex flex-wrap gap-x-5">
          <MainLinks job={job} />
          <SentApplicationLink job={job} />
          {decided ? (
            <Button type="button" variant="text" size="text" className="min-h-8" aria-expanded={choosing} aria-controls={actionsId} onClick={() => { setChoosing(!choosing); }}>
              Change status
            </Button>
          ) : null}
        </div>
        {duplicate ? <p className="text-xs text-muted">This job was posted before. Shortlist, apply or skip it on the earlier post.</p> : null}
        <div id={actionsId} hidden={duplicate || (decided && !choosing)} className="pt-2">
          <JobActions jobId={job.id} status={job.status} kind={job.kind} quiet={draftOpen} />
        </div>
      </div>

      {reply ? <JobReply key={reply.id} reply={reply} jobId={job.id} /> : takesOutcome(job) ? <JobOutcomePanel job={job} /> : null}
      {/* Once sent it is a record, opened with See your application; until then it needs the owner or their agent. */}
      {job.draft && job.draft.status !== 'sent' ? <DraftPanel jobId={job.id} draft={job.draft} closed={closed ?? undefined} /> : null}

      <Tabs defaultValue="post">
        <TabsList aria-label="About this job">
          <TabsTrigger value="post">{job.kind === 'opportunity' ? 'About them' : 'Job post'}</TabsTrigger>
          {hasHistory ? <TabsTrigger value="history">History{steps ? <span className="num"> {steps}</span> : null}</TabsTrigger> : null}
          <TabsTrigger value="details">Details</TabsTrigger>
        </TabsList>
        <TabsContent value="post"><Post job={job} /></TabsContent>
        {hasHistory ? <TabsContent value="history"><JobHistory job={job} /></TabsContent> : null}
        <TabsContent value="details"><Details job={job} /></TabsContent>
      </Tabs>
    </div>
  );
}
