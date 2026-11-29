import { Link } from 'react-router';
import { Button } from '../primitives/Button';
import { AppShell } from '../shell/AppShell';
import { NavLink } from '../shell/TopBar';
import { AirlockSection } from './AirlockSection';
import { AirlockStory } from './airlock3d/AirlockStory';
import { SHOW_3D_AIRLOCK } from './airlock3d/flag';
import { Hero } from './Hero';
import { HowItWorks } from './HowItWorks';
import { HybridDiagram } from './HybridDiagram';
import { MeasuredResults } from './MeasuredResults';
import { ProofStrip } from './ProofStrip';
import { Questions } from './Questions';
import { SAMPLE_PATH } from './paths';

/** The landing page at "/": hero, proof, how it works, the hybrid design, results and questions. */
export default function LandingPage() {
  return (
    <AppShell
      landing
      nav={
        <>
          <NavLink href="#how">How it works</NavLink>
          <NavLink href="#results">Results</NavLink>
        </>
      }
      action={
        <Button asChild variant="primary" size="sm">
          <Link to={SAMPLE_PATH}>Try a sample contract</Link>
        </Button>
      }
    >
      <Hero />
      {SHOW_3D_AIRLOCK && <AirlockStory />}
      <ProofStrip />
      <HowItWorks />
      <AirlockSection />
      <HybridDiagram />
      <MeasuredResults />
      <Questions />
    </AppShell>
  );
}
