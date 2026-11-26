import { ArrowLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DocumentSheet } from './components/DocumentSheet';
import { Button } from './primitives/Button';
import { AppShell } from './shell/AppShell';

const TITLES = {
  shield: 'Check the masking',
  review: 'Your review',
  history: 'History',
} as const;

/**
 * Stand-in for the SPEC routes whose screens are built next (Shield, Results, History). It keeps
 * the shell and the document sheet's shared transition working, and says plainly what is missing.
 */
export function PendingScreen({ screen }: { screen: keyof typeof TITLES }) {
  const [params] = useSearchParams();
  const sample = params.get('sample');
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    if (sample !== 'tenancy-dubai') return;
    let live = true;
    void import('@shared/fixtures/tenancy-dubai.txt?raw').then((m) => live && setText(m.default));
    return () => {
      live = false;
    };
  }, [sample]);

  return (
    <AppShell>
      <div className="mx-auto max-w-[1200px] px-4 pt-10 pb-24 sm:px-6">
        <Button asChild variant="ghost" size="sm" className="-ml-3">
          <Link to="/">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back
          </Link>
        </Button>
        <h1 className="mt-4 text-heading font-semibold text-fg">{TITLES[screen]}</h1>
        <p className="mt-3 max-w-[60ch] text-body text-fg-2">
          This screen is next on the build list. The design system, the document sheet and the shell
          it lives in are ready for it.
        </p>
        {screen !== 'history' && (
          <div className="relative mt-10">
            <div
              aria-hidden="true"
              className="lamp pointer-events-none absolute -inset-x-10 -inset-y-16"
            />
            <DocumentSheet
              label={sample ? 'Fictional sample tenancy agreement' : 'Your document'}
              className="mx-auto max-w-[46rem] px-6 py-8 sm:px-12 sm:py-12"
            >
              {sample ? (
                <pre className="font-serif text-doc whitespace-pre-wrap">
                  {text ?? 'Opening the sample…'}
                </pre>
              ) : (
                <p className="text-ink-muted">Pasting a contract arrives with the Shield screen.</p>
              )}
            </DocumentSheet>
          </div>
        )}
      </div>
    </AppShell>
  );
}
