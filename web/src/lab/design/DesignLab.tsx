import { InferenceMode } from 'firebase/ai';
import { AlertTriangle, FileText, Inbox } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { AirlockCrossing } from '../../ui/components/AirlockCrossing';
import { CROSSING_STAGES, type CrossingStage } from '../../ui/components/crossing';
import { DocumentSheet } from '../../ui/components/DocumentSheet';
import { EntityChip } from '../../ui/components/EntityChip';
import { LitCard } from '../../ui/components/LitCard';
import { MaskedValue, type MaskState } from '../../ui/components/MaskedValue';
import { Wordmark } from '../../ui/components/Wordmark';
import { useFirebase } from '../../ui/firebaseContext';
import { AmbientRays } from '../../ui/landing/AmbientRays';
import { SHOW_3D_AIRLOCK } from '../../ui/landing/airlock3d/flag';
import { ScenePreview } from '../../ui/landing/airlock3d/ScenePreview';
import { frames3dDrawn, framesDrawn } from '../../ui/landing/frameProbe';
import { cn } from '../../ui/lib/cn';
import { useCalm, useEntrance, useInferenceBusy } from '../../ui/motion/hooks';
import { setSimulatedInference } from '../../ui/motion/inferenceBusy';
import { fade, spring, STAGGER, staggered } from '../../ui/motion/presets';
import { Accordion, AccordionItem } from '../../ui/primitives/Accordion';
import { Button } from '../../ui/primitives/Button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '../../ui/primitives/Dialog';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/primitives/Popover';
import { Switch } from '../../ui/primitives/Switch';
import { useToast } from '../../ui/primitives/toastContext';
import { Tooltip } from '../../ui/primitives/Tooltip';
import { AppShell } from '../../ui/shell/AppShell';
import type { DeviceModelState } from '../../ui/shell/deviceModel';
import { DeviceStatusPill } from '../../ui/shell/DeviceStatusPill';
import { LegalLine } from '../../ui/shell/Footer';
import { OfflineBanner } from '../../ui/shell/OfflineBanner';
import { setTheme, useTheme } from '../../ui/shell/theme';
import { contrastRatio, aaThreshold } from '../../ui/theme/contrast';
import { CHIPS, THEMES, contrastPairs, type ChipKind } from '../../ui/theme/palette';

/**
 * Hidden /lab/design page: every token, component and state, in the current theme. Not linked
 * from the app. It also hosts the one exception to "WebGL only on the landing page": a small
 * preview of the landing effect, so its pause during on-device work can be checked here.
 */
export default function DesignLab() {
  const theme = useTheme();
  return (
    <AppShell>
      <div className="mx-auto max-w-[1200px] space-y-16 px-4 py-12 sm:px-6">
        <header className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="font-mono text-caption tracking-[0.08em] text-fg-3 uppercase">
              Lab · not linked from the app
            </p>
            <h1 className="mt-2 text-heading font-semibold">Design system</h1>
          </div>
          <div className="flex items-center gap-3 text-caption text-fg-2">
            <label htmlFor="theme-switch">Light theme</label>
            <Switch
              id="theme-switch"
              checked={theme === 'light'}
              onCheckedChange={(on) => setTheme(on ? 'light' : 'dark')}
            />
          </div>
        </header>
        <Colours />
        <Contrast />
        <Type />
        <Shape />
        <Buttons />
        <Controls />
        <Chips />
        <Sheet />
        <Crossing />
        <States />
        <Shell />
        <Motion />
        <Busy />
      </div>
    </AppShell>
  );
}

function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="text-title font-semibold">{title}</h2>
      {note && <p className="mt-1 max-w-[70ch] text-caption text-fg-2">{note}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Colours() {
  const theme = useTheme();
  return (
    <Block
      title="Colour"
      note="Solid tokens for the current theme. Paper and ink are the same in both themes."
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {Object.entries(THEMES[theme]).map(([name, hex]) => (
          <div key={name} className="surface rounded-card p-2">
            <div className="h-12 rounded-[8px] border border-line" style={{ background: hex }} />
            <p className="mt-2 font-mono text-caption text-fg">--{name}</p>
            <p className="font-mono text-caption text-fg-3">{hex}</p>
          </div>
        ))}
      </div>
    </Block>
  );
}

function Contrast() {
  const theme = useTheme();
  return (
    <Block
      title="Contrast (WCAG AA)"
      note="Computed live from palette.ts. Text needs 4.5:1, UI marks 3:1."
    >
      <div className="surface overflow-x-auto rounded-card">
        <table className="w-full min-w-[32rem] text-left text-caption">
          <tbody className="divide-y divide-line">
            {contrastPairs(theme).map((p) => {
              const r = contrastRatio(p.fg, p.bg);
              const pass = r >= aaThreshold(p.use);
              return (
                <tr key={p.where}>
                  <td className="px-4 py-2">
                    <span
                      className="inline-block rounded-[6px] px-2 py-0.5 font-medium"
                      style={{ color: p.fg, background: p.bg }}
                    >
                      Aa
                    </span>
                  </td>
                  <td className="px-4 py-2 text-fg-2">{p.where}</td>
                  <td className="px-4 py-2 font-mono">{r.toFixed(2)}:1</td>
                  <td
                    className={cn(
                      'px-4 py-2 font-mono',
                      pass ? 'text-accent-ink' : 'text-sev-high',
                    )}
                  >
                    {pass ? 'pass' : 'FAIL'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Block>
  );
}

function Type() {
  const rows: [string, string, string][] = [
    ['display', 'text-display font-semibold', 'Read it before you sign it.'],
    ['heading', 'text-heading font-semibold', 'Measured, not promised.'],
    ['title', 'text-title font-semibold', 'Masked on this device'],
    ['doc', 'font-serif text-doc', 'The Tenant shall pay AED 96,000 a year in four cheques.'],
    ['body', 'text-body', 'Airlock explains your contract. Your details stay here.'],
    ['caption', 'text-caption text-fg-2', 'Measured on Nov 24 to 26 · 141 of 142'],
  ];
  return (
    <Block
      title="Type scale"
      note="Six sizes. Geist Sans for interface, Geist Mono for numbers and payloads, Source Serif 4 for documents. Tabular figures everywhere."
    >
      <div className="space-y-4">
        {rows.map(([name, cls, sample]) => (
          <div
            key={name}
            className="grid gap-2 border-b border-line pb-4 sm:grid-cols-[8rem_1fr] sm:items-baseline"
          >
            <span className="font-mono text-caption text-fg-3">{name}</span>
            <span className={cls}>{sample}</span>
          </div>
        ))}
        <p className="font-mono text-caption text-fg-2">Geist Mono · [PERSON_1] · 0123456789</p>
      </div>
    </Block>
  );
}

function Shape() {
  return (
    <Block
      title="Radius, elevation and spacing"
      note="Radii 10 / 14 / 20. Two-layer shadows with a 1px top highlight. 4px grid."
    >
      <div className="grid gap-6 sm:grid-cols-3">
        <div className="surface grid h-24 place-items-center rounded-control text-caption text-fg-2">
          control · 10
        </div>
        <div className="surface grid h-24 place-items-center rounded-card text-caption text-fg-2">
          card · 14
        </div>
        <div className="surface-overlay grid h-24 place-items-center rounded-sheet text-caption text-fg-2">
          sheet · 20 · overlay
        </div>
      </div>
      <div className="mt-6 flex items-end gap-3">
        {[1, 2, 3, 4, 6, 8, 12, 16].map((n) => (
          <div key={n} className="text-center">
            <div className="bg-accent-wash" style={{ width: n * 4, height: n * 4 }} />
            <p className="mt-1 font-mono text-caption text-fg-3">{n * 4}</p>
          </div>
        ))}
      </div>
    </Block>
  );
}

function Buttons() {
  const variants = ['primary', 'secondary', 'ghost', 'quiet'] as const;
  return (
    <Block
      title="Buttons"
      note="Hover and focus are shown forced; tab through the row to see the real focus ring."
    >
      <div className="space-y-4">
        {variants.map((v) => (
          <div key={v} className="flex flex-wrap items-center gap-3">
            <span className="w-24 font-mono text-caption text-fg-3">{v}</span>
            <Button variant={v}>Default</Button>
            <Button variant={v} className="brightness-[1.06] [&.surface]:bg-overlay">
              Hover
            </Button>
            <Button
              variant={v}
              className="outline-2 outline-offset-2 outline-accent-ink outline-solid"
            >
              Focus
            </Button>
            <Button variant={v} disabled>
              Disabled
            </Button>
            <Button variant={v} loading>
              Loading
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <span className="w-24 font-mono text-caption text-fg-3">sizes</span>
          <Button size="sm" variant="primary">
            Small
          </Button>
          <Button size="md" variant="primary">
            Medium
          </Button>
          <Button size="lg" variant="primary">
            Large
          </Button>
        </div>
      </div>
    </Block>
  );
}

function Controls() {
  const toast = useToast();
  const [on, setOn] = useState(true);
  return (
    <Block title="Controls" note="Radix primitives restyled to the tokens.">
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-caption text-fg-2">
          <Switch checked={on} onCheckedChange={setOn} /> Mask dates ({on ? 'on' : 'off'})
        </label>
        <label className="flex items-center gap-2 text-caption text-fg-2">
          <Switch disabled /> Disabled
        </label>
        <Tooltip label="Placeholders replace each detected detail.">
          <Button variant="ghost">Tooltip</Button>
        </Tooltip>
        <Popover>
          <PopoverTrigger asChild>
            <Button>Popover</Button>
          </PopoverTrigger>
          <PopoverContent>
            <p className="text-body font-medium">A short explainer</p>
            <p className="mt-1 text-caption text-fg-2">Popovers sit on the overlay layer.</p>
          </PopoverContent>
        </Popover>
        <Dialog>
          <DialogTrigger asChild>
            <Button>Dialog</Button>
          </DialogTrigger>
          <DialogContent
            title="Send for the deep review?"
            description="Only the masked text leaves this device."
          >
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="ghost">Cancel</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button variant="primary">Send masked text</Button>
              </DialogClose>
            </div>
          </DialogContent>
        </Dialog>
        <Button onClick={() => toast('Copied to the clipboard')}>Toast</Button>
      </div>
      <Accordion type="single" collapsible className="mt-6 max-w-xl">
        <AccordionItem value="a" question="An accordion question">
          The answer animates its height with the Radix content height variable.
        </AccordionItem>
        <AccordionItem value="b" question="A second question">
          Another answer.
        </AccordionItem>
      </Accordion>
    </Block>
  );
}

function Chips() {
  const kinds = Object.keys(CHIPS) as ChipKind[];
  return (
    <Block
      title="Entity chips"
      note="Each chip's text names its type, so colour is never the only signal."
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2 rounded-card bg-paper p-4">
          {kinds.map((k, i) => (
            <EntityChip key={k} kind={k} placeholder={`[${k.toUpperCase()}_${i + 1}]`} />
          ))}
        </div>
        <div className="flex flex-wrap gap-2 surface rounded-card p-4">
          {kinds.map((k, i) => (
            <EntityChip
              key={k}
              surface="dark"
              kind={k}
              placeholder={`[${k.toUpperCase()}_${i + 1}]`}
            />
          ))}
        </div>
      </div>
    </Block>
  );
}

function Sheet() {
  const [state, setState] = useState<MaskState>('raw');
  const order: MaskState[] = ['raw', 'detected', 'masked'];
  return (
    <Block
      title="Document sheet and the decrypt"
      note="Step through raw, detected and masked. Under reduced motion the swap is instant."
    >
      <div className="mb-4 flex gap-2">
        {order.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={state === s ? 'primary' : 'secondary'}
            onClick={() => setState(s)}
          >
            {s}
          </Button>
        ))}
      </div>
      <DocumentSheet shared={false} label="Design lab sample" className="max-w-2xl p-8">
        This agreement is made between{' '}
        <MaskedValue
          value="Khalid Al Mansoori"
          kind="person"
          placeholder="[PERSON_1]"
          state={state}
        />{' '}
        and{' '}
        <MaskedValue
          value="Priya Venkataraman"
          kind="person"
          placeholder="[PERSON_2]"
          state={state}
        />
        , holder of passport{' '}
        <MaskedValue value="Z0000417" kind="id" placeholder="[ID_1]" state={state} />.
      </DocumentSheet>
    </Block>
  );
}

function Crossing() {
  const [stage, setStage] = useState<CrossingStage>('checking');
  return (
    <Block
      title="Airlock crossing"
      note="Every stage of the round trip. The landing section loops through them; the deep review dialog will set them from the pipeline."
    >
      <div className="mb-4 flex flex-wrap gap-2">
        {CROSSING_STAGES.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={stage === s ? 'primary' : 'secondary'}
            onClick={() => setStage(s)}
          >
            {s}
          </Button>
        ))}
      </div>
      <AirlockCrossing
        stage={stage}
        checkText="Checking against 3 masked values"
        device={
          <div className="rounded-[12px] bg-paper p-4 font-serif text-ink">
            Document on this device
          </div>
        }
        outbound={
          <p className="font-mono text-caption text-fg-2">
            <EntityChip surface="dark" kind="person" placeholder="[PERSON_1]" /> masked text
          </p>
        }
        answer={<p className="text-caption text-fg-2">The answer, still masked.</p>}
      />
    </Block>
  );
}

function States() {
  return (
    <Block title="Card states" note="Default with light and tilt, loading, empty and error.">
      <div className="grid gap-4 md:grid-cols-4">
        <LitCard className="p-5">
          <FileText className="size-5 text-fg-3" aria-hidden="true" />
          <p className="mt-3 text-body font-medium">Default</p>
          <p className="text-caption text-fg-2">Move the cursor over me.</p>
        </LitCard>
        <div className="surface rounded-card p-5" aria-busy="true">
          <div className="h-5 w-5 animate-pulse rounded-full bg-overlay" />
          <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-overlay" />
          <div className="mt-2 h-3 w-full animate-pulse rounded bg-overlay" />
          <p className="sr-only">Loading</p>
        </div>
        <div className="grid place-items-center rounded-card border border-dashed border-line-strong p-5 text-center">
          <Inbox className="size-5 text-fg-3" aria-hidden="true" />
          <p className="mt-2 text-caption text-fg-2">No reviews yet.</p>
        </div>
        <div className="surface rounded-card border-sev-high/40 p-5" role="alert">
          <AlertTriangle className="size-5 text-sev-high" aria-hidden="true" />
          <p className="mt-3 text-body font-medium">The review could not finish</p>
          <p className="text-caption text-fg-2">Masking and the quick read still work.</p>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap gap-4 text-caption">
        <span className="text-sev-high">High severity</span>
        <span className="text-sev-medium">Medium severity</span>
        <span className="text-sev-low">Low severity</span>
        <span className="text-accent-ink">On device</span>
        <span className="text-cloud-ink">Cloud</span>
      </div>
    </Block>
  );
}

function Shell() {
  const [offline, setOffline] = useState(false);
  const previews: DeviceModelState[] = [
    { phase: 'checking', progress: null, error: null },
    { phase: 'ready', progress: null, error: null },
    { phase: 'downloadable', progress: null, error: null },
    { phase: 'downloading', progress: 0.42, error: null },
    { phase: 'unavailable', progress: null, error: null },
  ];
  return (
    <Block
      title="Shell"
      note="Wordmark, every device pill state (each opens its explainer) and the offline banner."
    >
      <div className="flex flex-wrap items-center gap-4">
        <Wordmark />
        {previews.map((p) => (
          <DeviceStatusPill key={p.phase} preview={p} />
        ))}
      </div>
      <label className="mt-5 flex items-center gap-2 text-caption text-fg-2">
        <Switch checked={offline} onCheckedChange={setOffline} /> Show the offline banner
      </label>
      {offline && <OfflineBanner forceOffline />}
      <LegalLine className="mt-5 text-caption text-fg-2" />
    </Block>
  );
}

function Motion() {
  const item = useEntrance();
  const calm = useCalm();
  const [run, setRun] = useState(0);
  return (
    <Block
      title="Motion presets"
      note={`snappy ${JSON.stringify(spring.snappy)} · gentle ${JSON.stringify(spring.gentle)} · fade in ${fade.in.duration}s, out ${fade.out.duration}s · stagger ${STAGGER * 1000} ms. Reduced motion: ${calm ? 'on' : 'off'}.`}
    >
      <Button size="sm" onClick={() => setRun((n) => n + 1)}>
        Replay entrance
      </Button>
      <motion.ul
        key={run}
        initial="hidden"
        animate="shown"
        variants={staggered()}
        className="mt-4 grid gap-2 sm:grid-cols-5"
      >
        {['One', 'Two', 'Three', 'Four', 'Five'].map((w) => (
          <motion.li key={w} variants={item} className="surface rounded-card p-4 text-caption">
            {w}
          </motion.li>
        ))}
      </motion.ul>
    </Block>
  );
}

function Busy() {
  const busy = useInferenceBusy();
  const firebase = useFirebase();
  const [simulated, setSimulated] = useState(false);
  const [frames, setFrames] = useState(0);
  const [frames3d, setFrames3d] = useState(0);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setFrames(framesDrawn());
      setFrames3d(frames3dDrawn());
    }, 250);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => () => setSimulatedInference(false), []);

  const runReal = async () => {
    if (firebase.status !== 'ready') return;
    setResult('Running…');
    try {
      const r = await firebase.services.gateway.runDiagnostic({
        mode: InferenceMode.ONLY_ON_DEVICE,
        prompt: 'Reply with the single word: ready',
      });
      setResult(`Route ${r.route ?? 'unknown'}, ${Math.round(r.ms)} ms`);
    } catch (e) {
      setResult(`Failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <Block
      title="Inference busy signal"
      note="Heavy effects subscribe to this signal. The previews below are the landing page's WebGL effects (the light rays and the 3D airlock story): both frame counters must stop while the signal is up."
    >
      <div className="flex flex-wrap items-center gap-4">
        <p className="font-mono text-caption" data-testid="busy-state">
          busy: <span className={busy ? 'text-sev-medium' : 'text-accent-ink'}>{String(busy)}</span>
        </p>
        <p className="font-mono text-caption" data-testid="frames">
          frames drawn: {frames}
        </p>
        {SHOW_3D_AIRLOCK && (
          <p className="font-mono text-caption" data-testid="frames-3d">
            3D frames drawn: {frames3d}
          </p>
        )}
        <label className="flex items-center gap-2 text-caption text-fg-2">
          <Switch
            checked={simulated}
            onCheckedChange={(on) => {
              setSimulated(on);
              setSimulatedInference(on);
            }}
          />
          Simulate on-device work
        </label>
        <Button size="sm" disabled={firebase.status !== 'ready'} onClick={() => void runReal()}>
          Run one real on-device call
        </Button>
        {result && <p className="font-mono text-caption text-fg-2">{result}</p>}
      </div>
      <div className="relative mt-5 h-64 overflow-hidden rounded-card border border-line bg-base">
        <AmbientRays />
      </div>
      {SHOW_3D_AIRLOCK && (
        <div
          aria-hidden="true"
          className="relative mt-5 h-80 overflow-hidden rounded-card border border-line bg-base"
        >
          <ScenePreview />
        </div>
      )}
    </Block>
  );
}
