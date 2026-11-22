import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { Home } from './ui/Home';
import { NotFound } from './ui/NotFound';

const LabPage = lazy(() => import('./lab/LabPage'));

/** Renders the route table. /lab is a hidden diagnostics page, not linked from the UI. */
export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route
        path="/lab"
        element={
          <Suspense fallback={<p className="p-6">Loading lab…</p>}>
            <LabPage />
          </Suspense>
        }
      />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
