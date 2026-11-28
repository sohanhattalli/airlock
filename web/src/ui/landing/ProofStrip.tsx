import { measured } from '../../content/measured';
import { useCalm } from '../motion/hooks';
import CountUp from '../vendor/reactbits/CountUp';

/**
 * Real numbers only, derived from docs/proof.json, counting up once when they enter the viewport.
 * Hidden until the Full shield run is in proof.json.
 */
export function ProofStrip() {
  const calm = useCalm();
  if (measured.proof.length === 0) return null;
  return (
    <section aria-label="Measured results" className="border-t border-line bg-raised/40">
      <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6">
        <dl className="grid gap-x-6 gap-y-10 sm:grid-cols-2">
          {measured.proof.map((p) => (
            <div key={p.id} className="flex flex-col border-l border-line pl-5">
              <dt>
                <span className="mt-2 block text-body text-fg">{p.label}</span>
                <span className="mt-1 block text-caption text-fg-3">{p.detail}</span>
              </dt>
              <dd className="order-first text-heading font-semibold text-fg">
                {calm ? (
                  `${p.value.toFixed(p.decimals)}${p.suffix}`
                ) : (
                  <>
                    <CountUp
                      to={p.value}
                      from={0}
                      duration={1.4}
                      decimals={p.decimals}
                      trigger="view"
                      easing="easeOut"
                    />
                    {p.suffix}
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-10 text-caption text-fg-3">
          {measured.label}
          {measured.machine ? ` on a ${measured.machine}` : ''}.{' '}
          <a href="#results" className="text-fg-2 underline underline-offset-4 hover:text-fg">
            How these were measured
          </a>
        </p>
      </div>
    </section>
  );
}
