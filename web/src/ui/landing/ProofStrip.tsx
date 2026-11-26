import { measured } from '../../content/measured';
import { useCalm } from '../motion/hooks';
import CountUp from '../vendor/reactbits/CountUp';

/** Real numbers only, read from measured.json, counting up once when they enter the viewport. */
export function ProofStrip() {
  const calm = useCalm();
  return (
    <section aria-label="Measured results" className="border-t border-line bg-raised/40">
      <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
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
          {measured.label} on a {measured.machine}.
          {measured.provisional && ' Provisional until the full evaluation is published.'}{' '}
          <a href="#results" className="text-fg-2 underline underline-offset-4 hover:text-fg">
            How these were measured
          </a>
        </p>
      </div>
    </section>
  );
}
