import { Moon, Sun } from 'lucide-react';
import { Link } from 'react-router';
import { ChamberGlyph } from '../components/Wordmark';
import { setTheme, useTheme } from './theme';

export const REPO_URL = 'https://github.com/sohanhattalli/airlock';
export const LEGAL_LINE = 'Airlock helps you understand a document. It is not legal advice.';

/** The required legal line (AGENTS.md R8). Every results screen and the footer carry it. */
export function LegalLine({ className }: { className?: string }) {
  return <p className={className}>{LEGAL_LINE}</p>;
}

const linkClass = 'text-caption text-fg-2 transition-colors hover:text-fg';

/** The full footer: product and project links, credits, licence, theme switch and the legal line. */
export function Footer({ landing = false }: { landing?: boolean }) {
  const theme = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  const anchor = (id: string) => (landing ? `#${id}` : `/#${id}`);
  return (
    <footer className="border-t border-line">
      <div className="mx-auto grid max-w-[1200px] grid-cols-2 gap-x-6 gap-y-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="col-span-2 max-w-xs md:col-span-1">
          <span className="inline-flex items-center gap-2 text-fg">
            <ChamberGlyph />
            <span className="font-semibold tracking-[-0.03em]">Airlock</span>
          </span>
          <p className="mt-3 text-caption text-fg-2">
            Understand a contract before you sign it, without it leaving your device.
          </p>
        </div>
        <FooterColumn title="Product">
          <a className={linkClass} href={anchor('how')}>
            How it works
          </a>
          <a className={linkClass} href={anchor('airlock')}>
            The airlock
          </a>
          <a className={linkClass} href={anchor('results')}>
            Measured results
          </a>
          <a className={linkClass} href={anchor('questions')}>
            Questions
          </a>
          <Link className={linkClass} to="/history">
            History
          </Link>
        </FooterColumn>
        <FooterColumn title="Project">
          <a className={linkClass} href={REPO_URL}>
            Source on GitHub
          </a>
          <a className={linkClass} href={`${REPO_URL}/blob/main/CREDITS.md`}>
            Credits
          </a>
          <a className={linkClass} href={`${REPO_URL}/blob/main/LICENSE`}>
            Licence: Apache 2.0
          </a>
        </FooterColumn>
        <FooterColumn title="Built with">
          <span className="text-caption text-fg-2">Firebase AI Logic</span>
          <span className="text-caption text-fg-2">Gemini Nano in Chrome</span>
          <span className="text-caption text-fg-2">Gemini in the cloud</span>
        </FooterColumn>
      </div>
      <div className="mx-auto flex max-w-[1200px] flex-col gap-4 border-t border-line px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <LegalLine className="text-caption text-fg-2" />
        <button
          type="button"
          onClick={() => setTheme(next)}
          className="inline-flex items-center gap-2 self-start rounded-control px-2 py-1 text-caption text-fg-2 hover:text-fg"
        >
          {theme === 'dark' ? (
            <Sun className="size-4" aria-hidden="true" />
          ) : (
            <Moon className="size-4" aria-hidden="true" />
          )}
          Switch to {next} theme
        </button>
      </div>
    </footer>
  );
}

function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="font-mono text-[0.75rem] tracking-[0.08em] text-fg-3 uppercase">{title}</h2>
      <div className="mt-3 flex flex-col items-start gap-2">{children}</div>
    </div>
  );
}
