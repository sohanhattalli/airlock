import { Copy, Download, Laptop } from 'lucide-react';
import { Accordion as A } from 'radix-ui';
import { ChevronDown } from 'lucide-react';
import type { EntityMap, Receipt } from '../../core/types';
import { useCalm } from '../motion/hooks';
import { Button } from '../primitives/Button';
import { Drawer } from '../primitives/Drawer';
import { detailsKeptOnDevice } from '../../core/shieldView';
import { maskedLabel, promptVersionsUsed } from '../../core/receipt';
import { failureKind, modelName, modelsUsed, receiptText, stepName } from '../session/receiptText';
import CountUp from '../vendor/reactbits/CountUp';
import { PayloadView } from './AirlockDialog';
import { RouteBadge } from './parts';
import { SHIELD_TEXT, useCopy } from './lib';

const MODE: Record<string, string> = {
  ONLY_ON_DEVICE: 'Only on device',
  PREFER_ON_DEVICE: 'Device first',
  PREFER_IN_CLOUD: 'Cloud first',
  ONLY_IN_CLOUD: 'Only in cloud',
};

/** Shown on a saved review opened where its ledger is not stored. */
const LEDGER_ELSEWHERE =
  'The step-by-step log and the exact text sent are stored only on the device where you created this review.';

/** The privacy receipt: headline numbers, settings, every step, and exactly what was sent. */
export function ReceiptDrawer({
  open,
  onOpenChange,
  receipt,
  map,
  title,
  saved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receipt: Receipt;
  /** The entity map the receipt was built from, for the details-kept count. */
  map: EntityMap;
  title: string;
  /** A saved review opened on another device: counts and prompt versions from the saved copy. */
  saved?: { promptVersion: string; detailsKept: number };
}) {
  const copy = useCopy();
  const versions = saved
    ? saved.promptVersion.split(' ').filter((v) => v !== '')
    : promptVersionsUsed(receipt.entries);
  const models = modelsUsed(receipt.entries);
  const cloud = receipt.entries.filter((e) => e.routeUsed === 'IN_CLOUD');
  const deviceCalls = receipt.entries.filter(
    (e) => e.kind === 'call' && e.routeUsed === 'ON_DEVICE',
  ).length;
  const text = () => receiptText(receipt, map, title, saved);

  const download = () => {
    const url = URL.createObjectURL(new Blob([text()], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'airlock-receipt.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="Privacy receipt"
      description="Built from Airlock’s outbound ledger: every model call, where it ran and what it carried."
    >
      <dl className="grid grid-cols-2 gap-3">
        <Headline
          label={saved ? 'Details kept on the original device' : 'Details kept on this device'}
          value={saved?.detailsKept ?? detailsKeptOnDevice(map)}
        />
        <Headline
          label={`Contract characters sent, ${maskedLabel(receipt.unmaskedByChoice)}`}
          value={receipt.contractCharsSent}
        />
        <Headline label="Instruction characters sent" value={receipt.instructionCharsSent} />
        <div className="rounded-card border border-line p-3">
          <dt className="text-caption text-fg-3">Shield level</dt>
          <dd className="mt-1 text-title font-semibold text-fg">
            {SHIELD_TEXT[receipt.shieldLevel].name}
          </dd>
        </div>
      </dl>
      {receipt.otherCharsSent > 0 && (
        <p className="mt-3 text-caption text-fg-2">
          Also sent: {receipt.otherCharsSent.toLocaleString('en')} characters of your questions and
          the earlier review, for the chat.
        </p>
      )}

      <h3 className="mt-8 text-caption font-medium text-fg">Settings</h3>
      <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-caption">
        <dt className="text-fg-3">Prompt versions</dt>
        <dd className="font-mono break-words text-fg-2">
          {versions.length > 0 ? versions.join(' · ') : '—'}
        </dd>
        <dt className="text-fg-3">Models</dt>
        <dd className="font-mono break-words text-fg-2">
          {models.length > 0 ? models.join(' · ') : saved ? 'Recorded on the original device' : '—'}
        </dd>
      </dl>

      <h3 className="mt-8 text-caption font-medium text-fg">Every step</h3>
      {saved && <p className="mt-2 text-caption text-fg-2">{LEDGER_ELSEWHERE}</p>}
      <div className={saved ? 'hidden' : 'mt-2 overflow-x-auto'}>
        <table className="w-full min-w-[30rem] text-left text-caption">
          <caption className="sr-only">Model calls for this review</caption>
          <thead className="text-fg-3">
            <tr className="border-b border-line">
              <th scope="col" className="py-2 pr-3 font-normal">
                Step
              </th>
              <th scope="col" className="py-2 pr-3 font-normal">
                Mode asked
              </th>
              <th scope="col" className="py-2 pr-3 font-normal">
                Ran
              </th>
              <th scope="col" className="py-2 pr-3 font-normal">
                Model
              </th>
              <th scope="col" className="py-2 text-right font-normal">
                Time
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {receipt.entries.map((e) =>
              e.kind === 'event' ? (
                <tr key={e.id}>
                  <td className="py-2 pr-3 text-fg">{stepName(e.step)}</td>
                  <td colSpan={4} className="py-2 text-fg-2">
                    {e.note}
                  </td>
                </tr>
              ) : (
                <tr key={e.id}>
                  <td className="py-2 pr-3 text-fg">
                    {stepName(e.step)}
                    {!e.ok && <span className="ml-1 text-sev-high">· failed</span>}
                  </td>
                  <td className="py-2 pr-3 font-mono text-fg-2">
                    {MODE[e.modeRequested] ?? e.modeRequested}
                  </td>
                  <td className="py-2 pr-3">
                    {e.kind === 'blocked' ? (
                      <span className="text-fg-2">Blocked, nothing sent</span>
                    ) : e.routeUsed === null ? (
                      <span className="text-fg-2">No answer</span>
                    ) : (
                      <RouteBadge routes={[e.routeUsed]} />
                    )}
                  </td>
                  <td className="py-2 pr-3 font-mono text-fg-2">
                    {modelName(e)}
                    {e.kind === 'call' && !e.ok && (
                      <span className="block text-sev-high">{failureKind(e)}</span>
                    )}
                  </td>
                  <td className="py-2 text-right font-mono text-fg-2 tabular-nums">
                    {(e.ms / 1000).toFixed(1)} s
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>

      <h3 className="mt-8 text-caption font-medium text-fg">See exactly what was sent</h3>
      <p className="mt-1 flex items-start gap-1.5 text-caption text-fg-2">
        <Laptop className="mt-0.5 size-3.5 shrink-0 text-accent-ink" aria-hidden="true" />
        On-device steps never left the browser ({deviceCalls} {deviceCalls === 1 ? 'call' : 'calls'}{' '}
        ran on this computer).
      </p>
      {saved ? (
        <p className="mt-3 rounded-card border border-line p-4 text-body text-fg-2">
          {receipt.contractCharsSent.toLocaleString('en')} characters of masked contract text were
          sent to the cloud for this review. {LEDGER_ELSEWHERE}
        </p>
      ) : cloud.length === 0 ? (
        <p className="mt-3 rounded-card border border-line p-4 text-body text-fg-2">
          Nothing has been sent to the cloud for this document.
        </p>
      ) : (
        <A.Root type="multiple" className="mt-3 flex flex-col gap-2">
          {cloud.map((e, i) => (
            <A.Item key={e.id} value={e.id} className="rounded-card border border-line">
              <A.Header>
                <A.Trigger className="group flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-body text-fg">
                  <span>
                    {i + 1}. {stepName(e.step)}{' '}
                    <span className="font-mono text-caption text-fg-3">
                      {e.charsIn.toLocaleString('en')} characters · {modelName(e)}
                    </span>
                  </span>
                  <ChevronDown
                    className="size-4 shrink-0 text-fg-3 transition-transform group-data-[state=open]:rotate-180"
                    aria-hidden="true"
                  />
                </A.Trigger>
              </A.Header>
              <A.Content className="overflow-hidden data-[state=closed]:animate-[collapse_180ms_ease-in] data-[state=open]:animate-[expand_220ms_var(--ease-out-soft)]">
                <div
                  className="max-h-[50dvh] overflow-y-auto border-t border-line px-4 py-3"
                  tabIndex={0}
                >
                  <PayloadView payload={e.payload} />
                </div>
              </A.Content>
            </A.Item>
          ))}
        </A.Root>
      )}

      <div className="mt-8 flex flex-wrap gap-2 border-t border-line pt-5">
        <Button variant="secondary" onClick={() => void copy(text(), 'Receipt copied')}>
          <Copy className="size-4" aria-hidden="true" />
          Copy receipt
        </Button>
        <Button variant="secondary" onClick={download}>
          <Download className="size-4" aria-hidden="true" />
          Download receipt (.txt)
        </Button>
      </div>
    </Drawer>
  );
}

function Headline({ label, value }: { label: string; value: number }) {
  const calm = useCalm();
  return (
    <div className="rounded-card border border-line p-3">
      <dt className="text-caption text-fg-3">{label}</dt>
      <dd className="mt-1 text-title font-semibold text-fg tabular-nums" data-value={value}>
        {calm ? (
          value.toLocaleString('en')
        ) : (
          <CountUp to={value} from={0} duration={0.9} separator="," trigger="load" />
        )}
      </dd>
    </div>
  );
}
