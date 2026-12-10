import { FileText } from 'lucide-react';
import { formatFull } from '@/lib/format';
import { applyRoute, contactHref, foundIn, jobCompany, jobLocation, jobTitle, safeHref } from '@/lib/job-view';
import type { Job } from '@/schemas/gateway.schema';
import { DraftPanel } from './draft-panel';
import { Button } from './ui/button';
import { JobActions } from './job-actions';
import { ImagePreview } from './message-media';
import { SourceIcon } from './source-icon';
import { VoiceNote } from './voice-note';

/** One fact under the post: a small muted label over its value. */
function Fact({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

/**
 * Everything needed to judge one job, in reading order: what and where, the decision buttons, the
 * full post with the text read from its flyer, how to apply and where it was found, the agent's note.
 */
export function JobDetail({ job }: { job: Job }) {
  const route = applyRoute(job);
  const href = route.kind === 'link' ? safeHref(route.value) : route.kind === 'email' ? `mailto:${route.value}` : null;
  const place = [jobCompany(job), jobLocation(job)].filter(Boolean).join(' · ');
  const deadline = typeof job.extracted?.deadline === 'string' ? job.extracted.deadline : null;
  const contactLink = job.contact ? contactHref(job.contact) : null;
  const draftWaiting = job.draft?.status === 'pending' || job.draft?.status === 'changes_requested';
  const media = job.post.mediaUrl && job.post.messageId ? `/media/${job.post.messageId}` : null;

  return (
    <div className="flex flex-col gap-3 p-3">
      <div>
        <h3 className="text-base leading-snug font-bold">{jobTitle(job)}</h3>
        {place ? <p className="mt-0.5 text-[0.8125rem] text-muted">{place}</p> : null}
      </div>

      {job.status === 'duplicate' ? (
        <p className="text-xs text-muted">This is a repost of an earlier job, so it has no actions of its own.</p>
      ) : (
        <JobActions key={job.id} jobId={job.id} status={job.status} kind={job.kind} quiet={draftWaiting} />
      )}

      {/* Keyed apart from JobActions (a sibling): both reset when another job is chosen. */}
      {job.draft ? <DraftPanel key={`draft-${job.id}`} jobId={job.id} draft={job.draft} /> : null}

      <div className="flex flex-col gap-3">
        {job.post.text ? <p className="text-[0.8125rem] leading-relaxed whitespace-pre-line">{job.post.text}</p> : null}

        {job.post.ocrText ? (
          <div className="bg-paper p-2">
            <p className="text-[0.6875rem] font-bold text-muted">Read from the flyer. May contain errors.</p>
            <p className="mt-1 text-[0.8125rem] leading-relaxed whitespace-pre-line">{job.post.ocrText}</p>
          </div>
        ) : null}

        {media && job.post.type === 'image' ? <ImagePreview src={media} alt="Job flyer as posted" buttonLabel="Open the original flyer" /> : null}
        {media && job.post.type === 'audio' && job.post.messageId ? (
          // The docked player links back to #msg-<id> and scrolls the enclosing article into view.
          <article id={`msg-${job.post.messageId}`} aria-label="Voice note" className="scroll-mt-2">
            <VoiceNote src={media} title={`Voice note · ${foundIn(job)}`} messageId={job.post.messageId} />
          </article>
        ) : null}
        {media && job.post.type === 'document' ? (
          <Button asChild className="self-start">
            <a href={media} target="_blank" rel="noreferrer">
              <FileText aria-hidden className="size-4" strokeWidth={1.5} />
              Open the original document
            </a>
          </Button>
        ) : null}

        {job.post.deletedAt ? <p className="text-xs font-bold text-red">The poster deleted this message.</p> : null}
      </div>

      <dl className="grid grid-cols-1 gap-x-4 gap-y-2 border-t border-line-soft pt-3 text-[0.8125rem] sm:grid-cols-2">
        {job.kind === 'opportunity' && href ? (
          <Fact label="Link">
            <a href={href} target="_blank" rel="noreferrer noopener" className="break-all underline">{route.value}</a>
          </Fact>
        ) : null}
        {job.kind === 'opportunity' ? (
          <Fact label="Contact">
            <span className="break-all">
              {contactLink ? (
                <a href={contactLink} target="_blank" rel="noreferrer noopener" className="underline">{job.contact}</a>
              ) : (
                (job.contact ?? <span className="text-muted">Not found yet</span>)
              )}
            </span>
          </Fact>
        ) : (
          <Fact label="Apply via">
            <span className="break-all">{href ? <a href={href} target="_blank" rel="noreferrer noopener" className="underline">{route.value}</a> : route.value}</span>
          </Fact>
        )}
        {job.kind === 'job' || deadline ? <Fact label="Deadline">{deadline ?? <span className="text-muted">Not stated</span>}</Fact> : null}
        <Fact label="Found in">
          <span className="flex items-center gap-1.5">
            <SourceIcon platform={job.post.platform} />
            <span className="min-w-0 break-words">{foundIn(job)}</span>
          </span>
        </Fact>
        <Fact label="Found">
          <span className="num">{formatFull(job.createdAt)}</span>
        </Fact>
        <Fact label="Posted">
          <span className="num">{formatFull(job.post.sentAt)}</span>
        </Fact>
        <Fact label="Sending">{job.effectiveSendPolicy === 'send' ? 'Your agent may send its message itself' : 'Your agent drafts its message for you to approve'}</Fact>
      </dl>

      <div className="border-t border-line-soft pt-2">
        <p className="text-[0.6875rem] font-bold text-muted">Agent note</p>
        <p className="mt-0.5 text-[0.8125rem]">{job.note ?? 'No note yet.'}</p>
      </div>
    </div>
  );
}
