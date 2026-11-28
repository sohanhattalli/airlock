import type { ReactNode } from 'react';
import { Footer } from './Footer';
import { OfflineBanner } from './OfflineBanner';
import { StorageNotice } from './StorageNotice';
import { TopBar } from './TopBar';

/**
 * Frame for every screen: fixed top bar, offline banner, the notice when on-device storage is
 * blocked (app screens only), content and the footer with the legal line.
 */
export function AppShell({
  children,
  nav,
  action,
  landing = false,
}: {
  children: ReactNode;
  nav?: ReactNode;
  action?: ReactNode;
  landing?: boolean;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-control bg-overlay px-3 py-2 text-fg focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <TopBar nav={nav} action={action} landing={landing} />
      <main id="main" className="flex-1 pt-16">
        <OfflineBanner />
        {!landing && <StorageNotice />}
        {children}
      </main>
      <Footer landing={landing} />
    </div>
  );
}
