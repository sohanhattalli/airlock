import { ArrowUp, MessageSquare, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import { cn } from '../lib/cn';
import { Button } from '../primitives/Button';
import { CLOUD_OFF, cloudActivity, explainError, type CloudActivity } from '../session/errors';
import { notUnmaskedEntities } from '../../core/entityMap';
import { namesLeftVisible } from '../../core/nameCandidates';
import { chatFor, type Session } from '../session/store';

const SUGGESTED = [
  'What happens if I want to leave early?',
  'Which amounts could go up, and by how much?',
  'What should I clarify before signing?',
];

/**
 * Follow-up chat: one question field, three suggestions, a streaming reply with real names
 * restored on this device. Disabled, with the reason, when offline or over the limit.
 */
export function ChatBox({ session, online }: { session: Session; online: boolean }) {
  const [question, setQuestion] = useState('');
  const [log, setLog] = useState<{ q: string; a: string }[]>([]);
  const [streaming, setStreaming] = useState<{ q: string; a: string } | null>(null);
  // The failed question is kept so Retry can send it again; a failed question uses no turn.
  const [error, setError] = useState<{ error: unknown; since: string; q: string } | null>(null);
  const fieldId = useId();
  // Basic shield: names in the question that the masking would leave visible, waiting for a choice.
  const [nameCheck, setNameCheck] = useState<{ q: string; names: string[] } | null>(null);
  const max = session.services.config.maxChatTurns();
  const used = log.length;
  const cloudOff = !session.services.config.cloudEnabled();
  const reason = !online
    ? 'Chat needs an internet connection. Your review is still here on this device.'
    : cloudOff
      ? `${CLOUD_OFF} Chat needs the cloud, so it is not available right now.`
      : used >= max
        ? `This chat has reached its limit of ${max} questions.`
        : null;

  const ask = async (q: string, sendAsWritten = false) => {
    const text = q.trim();
    const chat = chatFor(session);
    if (!text || !chat || reason || streaming) return;
    const state = session.pipeline.getState();
    if (!sendAsWritten && state.status === 'done' && state.doc.map.shieldLevel === 'basic') {
      const names = namesLeftVisible(text, state.doc.map);
      if (names.length > 0) {
        setNameCheck({ q: text, names });
        return;
      }
    }
    setNameCheck(null);
    setError(null);
    const since = new Date().toISOString();
    setStreaming({ q: text, a: '' });
    try {
      const answer = await chat.ask(text, (soFar) => setStreaming({ q: text, a: soFar }));
      setLog((l) => [...l, { q: text, a: answer.reply }]);
      setQuestion('');
    } catch (e) {
      setError({ error: e, since, q: text });
    } finally {
      setStreaming(null);
    }
  };

  const turns = streaming ? [...log, streaming] : log;

  return (
    <section aria-labelledby="chat-title" className="surface rounded-card p-5 sm:p-6">
      <h2 id="chat-title" className="flex items-center gap-2 text-title font-semibold text-fg">
        <MessageSquare className="size-5 text-fg-3" aria-hidden="true" />
        Ask about this contract
      </h2>
      <p className="mt-1 text-caption text-fg-2">
        Your question is masked with the same placeholders before it is sent; the answer comes back
        with the real names restored here. {max - used} of {max} questions left.
      </p>

      {turns.length > 0 && (
        <ol className="mt-5 flex flex-col gap-4" aria-live="polite">
          {turns.map((t, i) => (
            <li key={i} className="flex flex-col gap-2">
              <p className="self-end rounded-card rounded-br-[4px] bg-overlay px-3.5 py-2 text-body text-fg">
                {t.q}
              </p>
              <p className="text-body whitespace-pre-wrap text-fg-2">
                {t.a || <span className="text-fg-3">Thinking…</span>}
              </p>
            </li>
          ))}
        </ol>
      )}

      {log.length === 0 && !streaming && (
        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTED.map((s) => (
            <button
              key={s}
              type="button"
              disabled={reason !== null}
              onClick={() => void ask(s)}
              className="rounded-full px-3 py-1.5 text-left text-caption text-fg-2 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:text-fg disabled:opacity-45"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        className="mt-4 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <label htmlFor={fieldId} className="sr-only">
          Your question
        </label>
        <input
          id={fieldId}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={reason !== null}
          maxLength={500}
          placeholder={reason ? 'Chat is not available' : 'Ask a question about this contract'}
          className={cn(
            'h-11 min-w-0 flex-1 rounded-control border border-line-strong bg-base px-3 text-body text-fg placeholder:text-fg-3 disabled:opacity-60',
          )}
        />
        <Button
          type="submit"
          variant="primary"
          className="h-11"
          disabled={reason !== null || question.trim() === ''}
          loading={streaming !== null}
          aria-label="Send question"
        >
          <ArrowUp className="size-4" aria-hidden="true" />
        </Button>
      </form>
      {reason && <p className="mt-2 text-caption text-fg-2">{reason}</p>}
      {nameCheck && (
        <div role="alert" className="mt-3 rounded-control border border-sev-medium/50 px-3 py-2.5">
          <p className="text-caption font-medium text-fg">
            These look like names and are not masked: {nameCheck.names.join(', ')}
          </p>
          <p className="mt-0.5 text-caption text-fg-2">
            Without the on-device model Airlock cannot check them. Sending the question now would
            send them to the cloud as written.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              autoFocus
              onClick={() => {
                setNameCheck(null);
                document.getElementById(fieldId)?.focus();
              }}
            >
              Edit question
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const s = session.pipeline.getState();
                if (s.status === 'done')
                  session.services.gateway.recordEvent({
                    docId: s.doc.docId,
                    step: 'chat',
                    promptVersion: 'basic-shield-check',
                    note: `Basic shield: the person chose "Send anyway" for ${nameCheck.names.length} name-like ${nameCheck.names.length === 1 ? 'value' : 'values'} in a chat question.`,
                    unmaskedByChoice: notUnmaskedEntities(nameCheck.names, s.doc.map).length,
                  });
                void ask(nameCheck.q, true);
              }}
            >
              Send anyway
            </Button>
          </div>
        </div>
      )}
      {error !== null && (
        <ChatError
          error={error.error}
          activity={cloudActivity(
            session.services.ledger.entriesFor(session.id),
            ['chat'],
            error.since,
          )}
          onRetry={reason === null && streaming === null ? () => void ask(error.q) : undefined}
        />
      )}
    </section>
  );
}

function ChatError({
  error,
  activity,
  onRetry,
}: {
  error: unknown;
  activity: CloudActivity;
  onRetry: (() => void) | undefined;
}) {
  const e = explainError(error, activity);
  return (
    <div role="alert" className="mt-3 rounded-control border border-line-strong px-3 py-2.5">
      <p className="text-caption font-medium text-fg">{e.title}</p>
      <p className="mt-0.5 text-caption text-fg-2">{e.body}</p>
      {e.detail && <p className="mt-0.5 font-mono text-caption text-fg-3">{e.detail}</p>}
      {onRetry && e.retry && (
        <Button size="sm" variant="secondary" className="mt-2.5" onClick={onRetry}>
          <RotateCcw className="size-3.5" aria-hidden="true" />
          Retry
        </Button>
      )}
    </div>
  );
}
