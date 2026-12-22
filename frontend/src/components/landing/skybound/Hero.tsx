import meadow from '@/assets/landing/skybound/meadow.webp';
import PlayLink from '@/components/ui/PlayLink';

function Hero(): JSX.Element {
  return (
    <section className="relative overflow-hidden bg-surface-primary md:h-[85vh] md:max-h-[820px] md:min-h-[600px]">
      <div className="absolute inset-0 hidden md:block" aria-hidden="true">
        <img
          src={meadow}
          alt=""
          width={1600}
          height={900}
          fetchPriority="high"
          decoding="async"
          className="h-full w-full object-cover object-center"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, #FFF8F0 0%, #FFF8F0 34%, rgba(255,248,240,0.96) 40%, rgba(255,248,240,0.86) 46%, rgba(255,248,240,0.5) 52%, rgba(255,248,240,0.14) 58%, rgba(255,248,240,0) 64%)',
          }}
        />
        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-b from-transparent to-surface-primary" />
      </div>

      <div className="relative h-[280px] overflow-hidden sm:h-[340px] md:hidden" aria-hidden="true">
        <img
          src={meadow}
          alt=""
          width={1600}
          height={900}
          fetchPriority="high"
          decoding="async"
          className="absolute left-1/2 top-1/2 w-[230%] max-w-none -translate-x-[60%] -translate-y-1/2 object-cover"
        />
        <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-b from-transparent to-surface-primary" />
      </div>

      <div className="relative mx-auto flex w-full max-w-content flex-col justify-center px-md pb-xl pt-lg sm:px-lg md:h-full md:pb-28 md:pt-16">
        <div className="max-w-[30rem] md:max-w-[22rem] lg:max-w-[32rem]">
          <h1 className="landing-rise font-display text-[2.75rem] font-semibold leading-[1.05] text-text-primary sm:text-5xl lg:text-6xl">
            Swap. Combine.
            <br />
            Tame.
          </h1>
          <p
            className="landing-rise mt-md max-w-[46ch] font-body text-lg leading-relaxed text-text-secondary md:max-w-[21rem] lg:max-w-[30rem]"
            style={{ animationDelay: '80ms' }}
          >
            Lead three little familiars across floating islands, mix their elements in quick fights, and befriend the
            wild ones.
          </p>

          <div
            className="landing-rise mt-lg flex flex-wrap items-center gap-x-4 gap-y-3"
            style={{ animationDelay: '160ms' }}
          >
            <PlayLink size="lg">Play now</PlayLink>
            <a
              href="#trailer"
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 font-body text-base font-medium text-text-secondary underline decoration-border decoration-2 underline-offset-4 transition-colors hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
            >
              Watch it first
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 3v10M4 9l4 4 4-4" />
              </svg>
            </a>
          </div>

          <p className="touch-only-hint mt-md items-start gap-2 rounded-md border border-border bg-surface-card px-3 py-2.5 font-body text-sm font-medium leading-snug text-text-primary shadow-card">
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="2" y="5" width="16" height="10" rx="1.5" />
              <path d="M5 8h.01M8 8h.01M11 8h.01M14 8h.01M6 12h8" />
            </svg>
            <span>You&rsquo;ll need a keyboard, so open this on a computer.</span>
          </p>

          <div
            className="landing-rise mt-md space-y-1 font-body text-sm text-text-secondary"
            style={{ animationDelay: '220ms' }}
          >
            <p>Free. No download, no sign-up.</p>
            <p>Plays best on a computer with a keyboard.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Hero;
