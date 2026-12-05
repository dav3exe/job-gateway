import { formatFull } from '@/lib/format';
import { originLabel } from '@/lib/job-view';
import { DocumentTile, ImagePreview } from './message-media';
import { SourceIcon } from './source-icon';
import { VoiceNote } from './voice-note';
import type { Message } from '@/schemas/gateway.schema';

const TYPE_LABELS: Record<string, string> = { text: 'Text', image: 'Image', audio: 'Voice note', video: 'Video', document: 'Document' };

/** One stored message with every text the gateway has for it: caption, image text, transcript. */
export function MessageItem({ message, score }: { message: Message; score?: number }) {
  const where = originLabel({ role: message.chatRole, chatName: message.chatName, isForwarded: message.isForwarded });
  const media = message.mediaUrl ? `/media/${message.id}` : null;
  // An image sent as a document is still an image: show it fitted, not in a document frame.
  const isImageFile = message.type === 'image' || (message.type === 'document' && (message.media?.mimetype ?? '').startsWith('image/'));
  const image = media && isImageFile ? media : null;
  const fileName = message.media?.fileName ?? 'Document';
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
      {message.ocrText ? (
        <div className="mt-1.5 bg-paper p-2">
          <p className="text-[0.6875rem] font-bold text-muted">Read from the image. May contain errors.</p>
          <p className="mt-0.5 text-[0.8125rem] whitespace-pre-line">{message.ocrText}</p>
        </div>
      ) : null}
      {message.transcript ? (
        <div className="mt-1.5 bg-paper p-2">
          <p className="text-[0.6875rem] font-bold text-muted">Voice note transcript. May contain errors.</p>
          <p className="mt-0.5 text-[0.8125rem] whitespace-pre-line">{message.transcript}</p>
        </div>
      ) : null}
      {!message.text && !message.ocrText && !message.transcript ? (
        <p className="mt-1 text-[0.8125rem] text-muted">{message.deletedAt ? 'Deleted by the sender.' : 'No readable text.'}</p>
      ) : null}
      {media && message.type === 'audio' ? <VoiceNote src={media} title={`Voice note · ${where}`} messageId={message.id} /> : null}
      </div>
      {image ? <ImagePreview src={image} alt={message.ocrText ? `Image: ${message.ocrText.slice(0, 120)}` : 'Image attached to this message'} /> : null}
      {media && message.type === 'document' && !isImageFile ? (
        <DocumentTile src={media} fileName={fileName} mimetype={message.media?.mimetype ?? ''} fileSize={message.media?.fileSize} />
      ) : null}
    </article>
  );
}
