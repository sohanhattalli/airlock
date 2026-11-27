import { History } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Wordmark } from '../components/Wordmark';
import { DeviceStatusPill } from './DeviceStatusPill';

/** The shared top bar: wordmark, optional page links, device status, History and one action. */
export function TopBar({
  nav,
  action,
  landing = false,
}: {
  nav?: ReactNode;
  action?: ReactNode;
  /** The landing page: the device pill shows its neutral label. */
  landing?: boolean;
}) {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-line bg-[color-mix(in_srgb,var(--bg-base)_90%,transparent)]">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-3 px-4 sm:gap-6 sm:px-6">
        <Link to="/" className="rounded-control" aria-label="Airlock home">
          <Wordmark />
        </Link>
        {nav && (
          <nav aria-label="Page" className="hidden items-center gap-1 md:flex">
            {nav}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <DeviceStatusPill landing={landing} />
          <Link
            to="/history"
            className="inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-caption font-medium text-fg-2 transition-colors hover:text-fg"
          >
            <History className="size-4" aria-hidden="true" />
            <span className="max-sm:sr-only">History</span>
          </Link>
          {action && <div className="hidden sm:block">{action}</div>}
        </div>
      </div>
    </header>
  );
}

/** A quiet in-page link for the top bar. */
export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      className="rounded-control px-3 py-1.5 text-caption font-medium text-fg-2 transition-colors hover:text-fg"
    >
      {children}
    </a>
  );
}
