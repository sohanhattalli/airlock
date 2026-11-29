import { ArrowRight, ClipboardPaste } from 'lucide-react';
import { motion } from 'motion/react';
import { Link } from 'react-router';
import { useCalm, useEntrance } from '../motion/hooks';
import { staggered } from '../motion/presets';
import { Button } from '../primitives/Button';
import BlurText from '../vendor/reactbits/BlurText';
import Magnet from '../vendor/reactbits/Magnet';
import { AmbientRays } from './AmbientRays';
import { DemoSheet } from './DemoSheet';
import { PASTE_PATH, SAMPLE_PATH } from './paths';

const HEADLINE = 'Read it before you sign it.';

/** The landing hero: headline, promise, the two actions and the live demo sheet. */
export function Hero() {
  const calm = useCalm();
  const item = useEntrance();
  return (
    <section aria-label="Introduction" className="relative isolate overflow-hidden">
      <AmbientRays />
      <div className="relative mx-auto grid max-w-[1200px] items-center gap-14 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16 lg:pt-24 lg:pb-28">
        <motion.div initial="hidden" animate="shown" variants={staggered(0.06, 0.15)}>
          <motion.p
            variants={item}
            className="inline-flex items-center gap-2 rounded-full border border-line bg-raised/60 py-1 pr-3 pl-2 font-mono text-caption text-fg-2"
          >
            <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
            For tenancy, job and freelance contracts
          </motion.p>

          {calm ? (
            <h1 className="mt-6 text-display font-semibold text-fg">{HEADLINE}</h1>
          ) : (
            <BlurText
              as="h1"
              text={HEADLINE}
              trigger="load"
              delay={55}
              stepDuration={0.32}
              blur={8}
              distance={14}
              direction="bottom"
              className="mt-6 max-w-[14ch] text-display font-semibold text-fg"
            />
          )}

          <motion.p variants={item} className="mt-6 max-w-[34ch] text-title text-fg-2">
            Airlock explains your contract. Your name, ID and address are masked on this device
            before anything is sent. You check every one.
          </motion.p>

          <motion.div variants={item} className="mt-9 flex flex-wrap items-center gap-3">
            <Magnet padding={40} magnetStrength={6} maxOffset={6} disabled={calm}>
              <Button asChild variant="primary" size="lg">
                <Link to={SAMPLE_PATH}>
                  Try a sample contract
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </Magnet>
            <Button asChild variant="secondary" size="lg">
              <Link to={PASTE_PATH}>
                <ClipboardPaste className="size-4 text-fg-2" aria-hidden="true" />
                Paste your own
              </Link>
            </Button>
          </motion.div>

          <motion.p variants={item} className="mt-6 text-caption text-fg-3">
            Free. Chrome on desktop. No sign-up.
          </motion.p>
        </motion.div>

        <div className="relative mx-auto w-full max-w-[36rem] lg:max-w-none">
          <DemoSheet />
        </div>
      </div>
    </section>
  );
}
