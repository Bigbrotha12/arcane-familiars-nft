import { Link } from 'react-router-dom';
import meadow from '@/assets/landing/skybound/meadow.webp';
import PlayLink from '@/components/ui/PlayLink';

function ClosingCall(): JSX.Element {
  return (
    <section className="relative overflow-hidden bg-surface-primary">
      <div className="relative min-h-[360px] sm:min-h-[400px]">
        <img
          src={meadow}
          alt=""
          width={1600}
          height={900}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-[62%_45%]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 md:hidden"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,248,240,0.97) 0%, rgba(255,248,240,0.94) 58%, rgba(255,248,240,0.72) 82%, rgba(255,248,240,0.35) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 hidden md:block"
          style={{
            background:
              'linear-gradient(90deg, rgba(255,248,240,0.97) 0%, rgba(255,248,240,0.94) 44%, rgba(255,248,240,0.62) 70%, rgba(255,248,240,0.08) 100%)',
          }}
        />
        <div className="relative mx-auto flex min-h-[360px] max-w-content items-center px-md py-2xl sm:min-h-[400px] sm:px-lg">
          <div className="max-w-[32rem]">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
              The meadow is waiting.
            </h2>
            <p className="mt-sm max-w-[44ch] font-body text-base leading-relaxed text-text-secondary">
              Three starters, five floating islets, one blighted stag to free. It runs in your browser, free.
            </p>
            <div className="mt-lg">
              <PlayLink size="lg">Play now</PlayLink>
            </div>
            <p className="mt-md font-body text-sm text-text-secondary">
              Still prefer the old one?{' '}
              <Link
                to="/classic"
                className="rounded-sm font-medium text-accent-hover underline underline-offset-2 hover:text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
              >
                Play the classic 2D game
              </Link>
              .
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ClosingCall;
