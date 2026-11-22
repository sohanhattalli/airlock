import { Route, Routes } from 'react-router';
import { Home } from './ui/Home';
import { NotFound } from './ui/NotFound';

/** Renders the route table; screens beyond Home arrive in later tasks. */
export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
