import { ArrowRight, ChevronDown, FileText, FileUp, Upload } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { DocumentSheet } from '../components/DocumentSheet';
import { cn } from '../lib/cn';
import { Button } from '../primitives/Button';
import { Popover, PopoverContent, PopoverTrigger } from '../primitives/Popover';
import { FileReadError, readContractFile } from '../session/readFile';
import { SAMPLES, type Sample } from '../session/samples';
import { startSession, type SessionSource } from '../session/store';
import { useAppServices } from '../session/useSession';
import { AppShell } from '../shell/AppShell';
import { ErrorPanel, ScriptedNote, ShortcutsHelp } from './parts';
import { PrepareModelPanel } from './PrepareModelPanel';
import { preloadScreens } from './preload';

/** "/start": paste, drop or choose a contract, or open a sample. Masking starts on continue. */
export default function StartScreen() {
  const services = useAppServices();
  const ready = services.status === 'ready' ? services.services : null;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [text, setText] = useState('');
  const [source, setSource] = useState<SessionSource>('paste');
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(params.get('samples') === 'open');
  const [pending, setPending] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const areaId = useId();
  const max = ready?.config.maxDocChars() ?? 60_000;
  useEffect(preloadScreens, []);

  // A sample chosen before the services finished loading starts as soon as they are ready.
  const [queued, setQueued] = useState<{ text: string; sample: Sample } | null>(null);
  useEffect(() => {
    if (!ready || !queued) return;
    const id = startSession(ready, {
      text: queued.text,
      title: queued.sample.title,
      source: 'sample',
      sample: queued.sample.name,
    });
    void navigate(`/shield/${id}`);
  }, [ready, queued, navigate]);

  const begin = () => {
    if (!ready || text.trim() === '') return;
    const id = startSession(ready, {
      text,
      title: source === 'file' ? 'Uploaded contract' : 'Pasted contract',
      source,
    });
    void navigate(`/shield/${id}`);
  };

  const chooseSample = async (sample: Sample) => {
    setMenuOpen(false);
    setPending(sample.name);
    try {
      setQueued({ text: await sample.load(), sample });
    } catch {
      setPending(null);
      setProblem('The sample could not be opened. Try again.');
    }
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    try {
      setText(await readContractFile(file));
      setSource('file');
    } catch (e) {
      setProblem(
        e instanceof FileReadError
          ? e.message
          : 'This file could not be read. Try pasting the text.',
      );
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void readFile(e.dataTransfer.files[0]);
  };

  const length = text.length;
  const tooLong = length > max;

  return (
    <AppShell>
      <div className="relative mx-auto max-w-[1200px] px-4 pt-10 pb-24 sm:px-6">
        <div
          aria-hidden="true"
          className="lamp pointer-events-none absolute inset-x-0 top-0 h-[36rem]"
        />
        <div className="relative mx-auto max-w-[46rem]">
          <h1 className="text-heading font-semibold text-fg">Start a review</h1>
          <p className="mt-3 max-w-[56ch] text-body text-fg-2">
            Paste the contract, drop a .txt or .pdf file, or try a fictional sample. Masking runs on
            this computer before anything is sent.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Popover open={menuOpen} onOpenChange={setMenuOpen}>
              <PopoverTrigger asChild>
                <Button variant="secondary" loading={pending !== null}>
                  <FileText className="size-4 text-fg-2" aria-hidden="true" />
                  Try a sample contract
                  <ChevronDown className="size-4 text-fg-3" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-[min(26rem,calc(100vw-32px))] p-2"
                aria-label="Sample contracts"
              >
                <p className="px-2 pt-1 pb-2 text-caption text-fg-3">
                  Every sample is fictional: invented people, companies and numbers.
                </p>
                <ul className="flex flex-col">
                  {SAMPLES.map((s) => (
                    <li key={s.name}>
                      <button
                        type="button"
                        onClick={() => void chooseSample(s)}
                        className="w-full rounded-control px-2 py-2 text-left hover:bg-raised focus-visible:bg-raised"
                      >
                        <span className="block text-body font-medium text-fg">{s.title}</span>
                        <span className="block text-caption text-fg-2">{s.description}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
            <Button variant="ghost" onClick={() => fileInput.current?.click()}>
              <Upload className="size-4" aria-hidden="true" />
              Choose a file
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".txt,.pdf,text/plain,application/pdf"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                void readFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <div className="relative mt-8">
          <PrepareModelPanel gateway={ready && !ready.scripted ? ready.gateway : null} />
          <DocumentSheet label="Your document" className="mx-auto max-w-[46rem]">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
              }}
              onDrop={onDrop}
              className="relative"
            >
              <label htmlFor={areaId} className="sr-only">
                Contract text
              </label>
              <textarea
                id={areaId}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setSource('paste');
                  setProblem(null);
                }}
                placeholder="Paste your contract here, or drop a .txt or .pdf file."
                spellCheck={false}
                className="block min-h-[26rem] w-full resize-y rounded-sheet bg-transparent px-6 py-8 font-serif text-doc text-ink placeholder:text-ink-muted focus:outline-none sm:px-12 sm:py-12"
              />
              <div
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-3 flex flex-col items-center justify-center gap-2 rounded-[16px] border-2 border-dashed border-[color-mix(in_srgb,var(--accent-ink)_70%,transparent)] bg-[color-mix(in_srgb,var(--paper)_88%,var(--accent))] font-sans text-body font-medium text-ink transition-opacity duration-150',
                  dragging ? 'opacity-100' : 'opacity-0',
                )}
              >
                <FileUp className="size-6" />
                Drop to read it on this device
              </div>
            </div>
          </DocumentSheet>

          <div className="mx-auto mt-5 flex max-w-[46rem] flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p
              className={cn('font-mono text-caption', tooLong ? 'text-sev-high' : 'text-fg-3')}
              aria-live="polite"
            >
              {length.toLocaleString('en')} of {max.toLocaleString('en')} characters
              {tooLong && '. Too long: try the main contract without appendices.'}
            </p>
            <Button
              variant="primary"
              size="lg"
              disabled={!ready || text.trim() === '' || tooLong}
              loading={services.status === 'loading' && text.trim() !== ''}
              onClick={begin}
            >
              Mask on this device
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
          <div className="mx-auto mt-4 max-w-[46rem] space-y-3">
            {problem && (
              <p role="alert" className="text-caption text-sev-high">
                {problem}
              </p>
            )}
            {services.status === 'error' && (
              <ErrorPanel error={services.error} activity="none" onRetry={services.retry} />
            )}
            {ready && <ScriptedNote text={ready.scripted} />}
            <div className="flex justify-end">
              <ShortcutsHelp />
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
