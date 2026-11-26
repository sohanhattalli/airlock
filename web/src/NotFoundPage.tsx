import { Link } from 'react-router';
import { Button } from './ui/primitives/Button';
import { AppShell } from './ui/shell/AppShell';

/** Unknown routes: a short message inside the shell and a way back. */
export function NotFoundPage() {
  return (
    <AppShell>
      <div className="mx-auto flex max-w-[1200px] flex-col items-start gap-4 px-4 py-28 sm:px-6">
        <p className="font-mono text-[0.75rem] tracking-[0.08em] text-fg-3 uppercase">404</p>
        <h1 className="text-heading font-semibold text-fg">There is nothing on this page.</h1>
        <Button asChild variant="secondary">
          <Link to="/">Back to Airlock</Link>
        </Button>
      </div>
    </AppShell>
  );
}
