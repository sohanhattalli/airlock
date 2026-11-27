// Plain sentences for every failure a screen can show: what happened, and what to do next.
import { ChatLimitError, ChatOfflineError } from '../../core/chat';
import { IngestError } from '../../core/pipeline';

export interface Explained {
  title: string;
  body: string;
  /** Whether trying the same thing again can help. */
  retry: boolean;
}

const named = (e: unknown, name: string) =>
  e instanceof Error && (e.name === name || e.constructor.name === name);

/** Maps an error to a short title and a plain sentence. Never shows a stack or a raw code. */
export function explainError(error: unknown): Explained {
  if (error instanceof IngestError)
    return { title: 'This document can’t be read', body: error.message, retry: false };
  if (named(error, 'LeakError'))
    return {
      title: 'Airlock stopped the send',
      body: 'An original detail was still in the outgoing text, so nothing was sent. Check the masking and try again.',
      retry: true,
    };
  if (named(error, 'RawRouteError'))
    return {
      title: 'The on-device model didn’t answer',
      body: 'Masking only runs on this computer, and Chrome’s model did not handle it, so nothing was sent anywhere. Try again, or reload the page.',
      retry: true,
    };
  if (named(error, 'SchemaError'))
    return {
      title: 'The answer came back incomplete',
      body: 'The model’s reply did not have the expected shape, even after a second try. Nothing broken was shown. Try again.',
      retry: true,
    };
  if (named(error, 'OutputGuardError'))
    return {
      title: 'Airlock held back the answer',
      body: 'The reply broke one of Airlock’s safety rules twice, so it was not shown. Try again.',
      retry: true,
    };
  if (named(error, 'ResponseTooLongError'))
    return {
      title: 'The review was too long',
      body: 'It did not fit in the model’s answer, even with a higher limit, so nothing cut-off was shown. Try again in a moment.',
      retry: true,
    };
  if (named(error, 'CloudDisabledError'))
    return {
      title: 'Cloud review is switched off',
      body: 'Airlock’s cloud steps are turned off right now, and nothing was sent. Masking and the quick read still work on this device.',
      retry: false,
    };
  if (named(error, 'CloudBusyError'))
    return {
      title: 'The cloud review is busy',
      body: 'Too many requests right now. Try again in a minute; nothing was sent twice.',
      retry: true,
    };
  if (named(error, 'CloudSlowError') || named(error, 'AbortError') || named(error, 'TimeoutError'))
    return {
      title: 'The cloud review is slow right now',
      body: 'It did not answer in time, so Airlock stopped waiting. Try again in a minute.',
      retry: true,
    };
  if (named(error, 'DailyLimitError'))
    return {
      title: 'Today’s free cloud review limit has been reached',
      body: 'Masking and the quick read still work on this device. You can run a lite review here instead.',
      retry: false,
    };
  if (named(error, 'BudgetError'))
    return {
      title: 'A section was too long for the device',
      body: 'Airlock splits long sections and tries again. If this stays, try a shorter document.',
      retry: true,
    };
  if (error instanceof ChatOfflineError)
    return { title: 'You’re offline', body: error.message, retry: false };
  if (error instanceof ChatLimitError)
    return { title: 'Question limit reached', body: error.message, retry: false };
  return {
    title: 'Something went wrong',
    body: 'Airlock could not finish this step. Nothing about your document was sent. Try again.',
    retry: true,
  };
}
