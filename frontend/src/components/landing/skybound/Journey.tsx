import guardian from '@/assets/landing/skybound/guardian.webp';
import { ISLET_PATH, JOURNEY_STEPS } from './skyboundData';

function Journey(): JSX.Element {
  return (
    <section id="journey" className="bg-surface-primary py-3xl">
      <div className="mx-auto max-w-content px-md sm:px-lg">
        <div className="grid items-center gap-2xl lg:grid-cols-12 lg:gap-xl">
          <div className="lg:col-span-6">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
              Five islets, from home to the Guardian.
            </h2>
            <ol className="relative mt-lg space-y-lg">
              <li aria-hidden="true" className="absolute bottom-5 left-4 top-5 w-0.5 list-none bg-border" />
              {JOURNEY_STEPS.map((step, index) => (
                <li key={step.title} className="relative flex gap-md">
                  <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-hover font-display text-sm font-semibold text-white">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-display text-[1.2rem] font-semibold leading-tight text-text-primary">
                      {step.title}
                    </h3>
                    <p className="mt-1 max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
                      {step.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-lg flex flex-wrap items-center gap-x-2 gap-y-1 font-body text-sm text-text-secondary">
              {ISLET_PATH.map((name, index) => (
                <span key={name} className="inline-flex items-center gap-2">
                  {index > 0 && (
                    <span aria-hidden="true" className="text-text-secondary">
                      &rarr;
                    </span>
                  )}
                  <span>{name}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6">
            <img
              src={guardian}
              alt="The Meadow Guardian, a blighted purple stag, on its glowing arena"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full rounded-lg border border-border shadow-card-hover"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

export default Journey;
