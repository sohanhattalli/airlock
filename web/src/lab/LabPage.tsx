import { useFirebase } from '../ui/firebaseContext';
import { DevicePanel } from './DevicePanel';
import { EnvironmentPanel } from './EnvironmentPanel';
import { MaskEvalPanel } from './MaskEvalPanel';
import { ModesPanel } from './ModesPanel';
import { PipelinePanel } from './PipelinePanel';
import { ErrorView } from './Panel';
import { StructuredPanel } from './StructuredPanel';
import { useOnline } from './useOnline';

/** The hidden /lab diagnostics page: environment, on-device model, mode comparison, structured output. */
export default function LabPage() {
  const firebase = useFirebase();
  const online = useOnline();

  return (
    <main className="mx-auto max-w-6xl space-y-4 bg-slate-50 p-6 text-slate-900">
      <header>
        <h1 className="text-2xl font-semibold">Airlock lab</h1>
        <p className="text-sm text-slate-600">
          Diagnostics for Firebase AI Logic hybrid inference. Not linked from the app.
        </p>
      </header>
      {firebase.status === 'loading' && <p>Starting Firebase…</p>}
      {firebase.status === 'error' && (
        <section className="rounded-lg border border-red-300 bg-white p-4">
          <h2 className="text-lg font-semibold">Firebase failed to start</h2>
          <ErrorView error={firebase.error} online={online} />
        </section>
      )}
      {firebase.status === 'ready' && (
        <>
          <EnvironmentPanel services={firebase.services} online={online} />
          <DevicePanel services={firebase.services} online={online} />
          <ModesPanel services={firebase.services} online={online} />
          <StructuredPanel services={firebase.services} online={online} />
          <MaskEvalPanel services={firebase.services} online={online} />
          <PipelinePanel services={firebase.services} online={online} />
        </>
      )}
    </main>
  );
}
