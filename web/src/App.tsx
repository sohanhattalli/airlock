import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react';
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { NotFoundPage } from './NotFoundPage';
import LandingPage from './ui/landing/LandingPage';
import { routeFade } from './ui/motion/presets';
import { loadHistory, loadReview, loadShield, loadStart } from './ui/screens/preload';
import { ToastProvider } from './ui/primitives/Toast';
import { TooltipProvider } from './ui/primitives/Tooltip';

const StartScreen = lazy(loadStart);
const ShieldScreen = lazy(loadShield);
const ReviewScreen = lazy(loadReview);
const HistoryScreen = lazy(loadHistory);
const LabPage = lazy(() => import('./lab/LabPage'));
const DesignLab = lazy(() => import('./lab/design/DesignLab'));

const lazyPage = (node: ReactNode) => (
  <Suspense fallback={<p className="p-6 text-fg-2">Loading…</p>}>{node}</Suspense>
);

/** Scrolls to the top on a new path; hash links keep the browser's own behaviour. */
function useScrollReset(pathname: string, hash: string) {
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
  }, [pathname, hash]);
}

/**
 * The route table. Routes cross-fade; the document sheet keeps continuity between them through
 * its shared layoutId. /lab and /lab/design are hidden diagnostics pages, not linked from the UI.
 */
export function App() {
  const location = useLocation();
  useScrollReset(location.pathname, location.hash);
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <ToastProvider>
          <LayoutGroup>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                variants={routeFade}
                initial="hidden"
                animate="shown"
                exit="gone"
              >
                <Routes location={location}>
                  <Route path="/" element={<LandingPage />} />
                  <Route path="/start" element={lazyPage(<StartScreen />)} />
                  <Route path="/shield/:id" element={lazyPage(<ShieldScreen />)} />
                  <Route path="/review/:id" element={lazyPage(<ReviewScreen />)} />
                  <Route path="/history" element={lazyPage(<HistoryScreen />)} />
                  <Route path="/lab" element={lazyPage(<LabPage />)} />
                  <Route path="/lab/design" element={lazyPage(<DesignLab />)} />
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </motion.div>
            </AnimatePresence>
          </LayoutGroup>
        </ToastProvider>
      </TooltipProvider>
    </MotionConfig>
  );
}
