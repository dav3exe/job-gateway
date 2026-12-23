import Link from 'next/link';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatFull, formatTime } from '@/lib/format';
import { originLabel } from '@/lib/job-view';
import { ExpandableText } from './expandable-text';
import { DocumentTile, ImagePreview } from './message-media';
import { SourceIcon } from './source-icon';
import { VoiceNote } from './voice-note';
import { firstChars } from '@/lib/text';
import type { Message } from '@/schemas/gateway.schema';

export const TYPE_LABELS: Record<string, string> = { text: 'Text', image: 'Image', audio: 'Voice note', video: 'Video', document: 'Document' };

interface MessageItemProps {
  message: Message;
  /** Search relevance, shown on the right of the meta line. */
  score?: number;
  /**
   * row: a line in a list of messages from many chats (time, chat and kind above the text).
   * bubble: one message in a conversation (Messages): yours on the right, the time at the foot.
   */
  variant?: 'row' | 'bubble';
  /** The message the page was opened at (a link from Search or a voice note): ruled in ink. */
  highlighted?: boolean;
}

/** One stored message with every text the gateway has for it: caption, image text, transcript. */
export function MessageItem({ message, score, variant = 'row', highlighted = false }: MessageItemProps) {
  const where = originLabel({ role: message.chatRole, chatName: message.chatName, isForwarded: message.isForwarded });
  const media = message.mediaUrl ? message.id : null;
  // An image sent as a document is still an image: show it fitted, not in a document frame.
  const isImageFile = message.type === 'image' || (message.type === 'document' && (message.media?.mimetype ?? '').startsWith('image/'));
  const image = media && isImageFile ? media : null;
  const fileName = message.media?.fileName ?? 'Document';
  // The docked player links back to the note in its chat on Messages, which stays right whichever chat is newest.
  const voice =
    media && message.type === 'audio'
      ? { title: `Voice note · ${where}`, back: `/messages?chat=${encodeURIComponent(message.chatId)}&message=${encodeURIComponent(message.id)}&at=${encodeURIComponent(message.sentAt)}#msg-${message.id}` }
      : null;
  const imageAlt = message.ocrText ? `Image: ${firstChars(message.ocrText, 120)}` : 'Image attached to this message';
  const document = media && message.type === 'document' && !isImageFile ? (
    <DocumentTile mediaId={media} fileName={fileName} mimetype={message.media?.mimetype ?? ''} fileSize={message.media?.fileSize} />
  ) : null;

  if (variant === 'bubble') {
    const mine = message.fromMe;
    // Who sent it ("You" for your own; other people by name once the gateway sends names), and "Forwarded".
    const label = [mine ? 'You' : message.senderName?.trim(), message.isForwarded ? 'Forwarded' : null].filter(Boolean).join(' · ');
    return (
      <article
        id={`msg-${message.id}`}
        aria-label={`${mine ? 'You' : 'Message'}, ${formatFull(message.sentAt)}`}
        className={`flex scroll-mt-16 ${mine ? 'justify-end' : 'justify-start'}`}
      >
        <div
          className={`flex w-fit max-w-[min(34rem,88%)] min-w-0 flex-col gap-1.5 px-3.5 py-2.5 ${mine ? 'bg-[#e6e6ec]' : 'bg-white shadow-[0_1px_2px_rgb(17_17_17/0.07)]'} ${highlighted ? 'outline-2 outline-ink' : ''}`}
        >
          {label ? <p className="text-[0.6875rem] font-bold text-muted">{label}</p> : null}
          {image ? <ImagePreview mediaId={image} alt={imageAlt} /> : null}
          {voice ? <VoiceNote title={voice.title} messageId={message.id} seconds={message.media?.seconds} returnHref={voice.back} inline /> : null}
          {message.text ? <p className="text-[0.8125rem] leading-relaxed break-words whitespace-pre-line">{message.text}</p> : null}
          <MachineText message={message} className={mine ? 'bg-white/70' : 'bg-paper'} />
          {document}
          {!message.text && !message.ocrText && !message.transcript && !media ? (
            <p className="text-[0.8125rem] text-muted">{message.deletedAt ? 'Deleted by the sender.' : 'No readable text.'}</p>
          ) : null}
          {message.job ? (
            <Link href={`/jobs?job=${encodeURIComponent(message.job.id)}`} className="text-xs font-medium underline">
              {message.job.title ? `Became a job: ${message.job.title}` : 'See the job from this message'}
            </Link>
          ) : null}
          <p className="num self-end text-[0.6875rem] text-muted">
            <Tooltip>
              <TooltipTrigger asChild>
                <time dateTime={message.sentAt}>
                  {formatTime(message.sentAt)}
                  {/* A tooltip does not open on tap or for a screen reader, so the full date is also read out. */}
                  <span className="sr-only">{`, ${formatFull(message.sentAt)}`}</span>
                </time>
              </TooltipTrigger>
              <TooltipContent>{formatFull(message.sentAt)}</TooltipContent>
            </Tooltip>
          </p>
        </div>
      </article>
    );
  }

  return (
    <article id={`msg-${message.id}`} className="flex scroll-mt-16 gap-3 border-b border-line-soft px-3 py-2.5 last:border-b-0">
      <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
        <span className="num">{formatFull(message.sentAt)}</span>
        <span className="inline-flex items-center gap-1">
          · <SourceIcon platform={message.platform} className="size-3" /> {where}
        </span>
        <span>· {TYPE_LABELS[message.type] ?? message.type}</span>
        {score !== undefined ? <span className="num ml-auto font-bold text-ink">match {score.toFixed(2)}</span> : null}
      </div>
      {message.text ? <p className="mt-1 text-[0.8125rem] leading-relaxed whitespace-pre-line">{message.text}</p> : null}
      <MachineText message={message} className="mt-1.5 bg-paper" />
      {!message.text && !message.ocrText && !message.transcript ? (
        <p className="mt-1 text-[0.8125rem] text-muted">{message.deletedAt ? 'Deleted by the sender.' : 'No readable text.'}</p>
      ) : null}
      {voice ? <VoiceNote title={voice.title} messageId={message.id} seconds={message.media?.seconds} returnHref={voice.back} /> : null}
      </div>
      {image ? <ImagePreview mediaId={image} alt={imageAlt} /> : null}
      {document}
    </article>
  );
}

/** Text the gateway read from an image or heard in a voice note, in a paper box marked as machine-read. */
function MachineText({ message, className = 'bg-paper' }: { message: Message; className?: string }) {
  return (
    <>
      {message.ocrText ? (
        <div className={`p-2 ${className}`}>
          <p className="text-[0.6875rem] font-bold text-muted">Read from the image. May contain errors.</p>
          <ExpandableText lines={4} className="mt-0.5 break-words text-[0.8125rem]">
            {message.ocrText}
          </ExpandableText>
        </div>
      ) : null}
      {message.transcript ? (
        <div className={`p-2 ${className}`}>
          <p className="text-[0.6875rem] font-bold text-muted">Transcript. May contain errors.</p>
          <ExpandableText className="mt-0.5 break-words text-[0.8125rem]">{message.transcript}</ExpandableText>
        </div>
      ) : null}
    </>
  );
}
