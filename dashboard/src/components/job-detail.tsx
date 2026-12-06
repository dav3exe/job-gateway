import Image from 'next/image';
import { formatFull } from '@/lib/format';
import { applyRoute, contactHref, jobCompany, jobTitle, safeHref, sourceLabel } from '@/lib/job-view';
import type { Job } from '@/schemas/gateway.schema';
import { DraftPanel } from './draft-panel';
import { JobActions } from './job-actions';
import { SourceIcon } from './source-icon';
import { StatusBadge } from './status-badge';

/** Everything needed to judge one job: its facts, the flyer, the text read from it, the agent's note, the actions. */
export function JobDetail({ job }: { job: Job }) {
  const route = applyRoute(job);
  const href = route.kind === 'link' ? safeHref(route.value) : route.kind === 'email' ? `mailto:${route.value}` : null;
  const company = jobCompany(job);
  const deadline = typeof job.extracted?.deadline === 'string' ? job.extracted.deadline : null;
  const contactLink = job.contact ? contactHref(job.contact) : null;
  const draftWaiting = job.draft?.status === 'pending' || job.draft?.status === 'changes_requested';

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex items-start gap-2">
        <h3 className="text-base leading-snug font-bold">{jobTitle(job)}</h3>
        <span className="ml-auto shrink-0">
          <StatusBadge status={job.status} />
        </span>
      </div>

      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1 text-[0.8125rem]">
        {job.kind === 'opportunity' ? (
          <>
            <dt className="text-muted">Kind</dt>
            <dd className="font-bold">Opportunity: reach out directly</dd>
            <dt className="text-muted">Contact</dt>
            <dd className="break-all">
              {contactLink ? (
                <a href={contactLink} target="_blank" rel="noreferrer noopener" className="underline">{job.contact}</a>
              ) : (
                (job.contact ?? <span className="text-muted">Not found yet</span>)
              )}
            </dd>
          </>
        ) : null}
        {company ? (
          <>
            <dt className="text-muted">Company</dt>
            <dd>{company}</dd>
          </>
        ) : null}
        <dt className="text-muted">Apply via</dt>
        <dd className="break-all">{href ? <a href={href} target="_blank" rel="noreferrer noopener" className="underline">{route.value}</a> : route.value}</dd>
        {deadline ? (
          <>
            <dt className="text-muted">Deadline</dt>
            <dd>{deadline}</dd>
          </>
        ) : null}
        <dt className="text-muted">Source</dt>
        <dd className="flex items-center gap-1.5">
          <SourceIcon platform={job.post.platform} />
          {sourceLabel(job)}
        </dd>
        <dt className="text-muted">Posted</dt>
        <dd className="num">{formatFull(job.post.sentAt)}</dd>
        <dt className="text-muted">Sending</dt>
        <dd>{job.effectiveSendPolicy === 'send' ? 'Your agent may send its message itself' : 'Your agent drafts its message for you to approve'}</dd>
      </dl>

      {job.draft ? <DraftPanel key={job.id} jobId={job.id} draft={job.draft} /> : null}

      {job.status === 'duplicate' ? (
        <p className="text-xs text-muted">This is a repost of an earlier job, so it has no actions of its own.</p>
      ) : (
        <JobActions key={job.id} jobId={job.id} status={job.status} kind={job.kind} quiet={draftWaiting} />
      )}

      <div tabIndex={0} role="region" aria-label="Job post" className="scroll-panel flex flex-col gap-3 lg:max-h-[calc(100dvh-24rem)] lg:overflow-y-auto">
      {job.post.mediaUrl && job.post.messageId ? (
        <a href={`/media/${job.post.messageId}`} target="_blank" rel="noreferrer" className="relative block h-56 shrink-0 border border-line bg-paper" aria-label="Open the original flyer image in a new tab">
          <Image src={`/media/${job.post.messageId}`} alt="Job flyer as posted" fill unoptimized sizes="400px" className="object-contain" />
        </a>
      ) : null}

      {job.post.text ? <p className="text-[0.8125rem] leading-relaxed whitespace-pre-line">{job.post.text}</p> : null}

      {job.post.ocrText ? (
        <div className="bg-paper p-2">
          <p className="text-[0.6875rem] font-bold text-muted">Read from the image. May contain errors.</p>
          <p className="mt-1 text-[0.8125rem] leading-relaxed whitespace-pre-line">{job.post.ocrText}</p>
        </div>
      ) : null}

      {job.post.deletedAt ? <p className="text-xs font-bold text-red">The poster deleted this message.</p> : null}

      <div className="border-t border-line-soft pt-2">
        <p className="text-[0.6875rem] font-bold text-muted">Agent note</p>
        <p className="mt-0.5 text-[0.8125rem]">{job.note ?? 'No note yet.'}</p>
      </div>
      </div>

    </div>
  );
}
