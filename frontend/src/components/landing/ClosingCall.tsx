import { Link } from 'react-router-dom';
import { portraitFor } from '@/components/landing/landingData';
import Button from '@/components/ui/Button';

const LINE_UP = ['honeyBear', 'emberFox', 'frostHare', 'glacierOwl', 'moonMoth'];

const PANEL_SPARKLES = [
  { top: '18%', left: '8%', delay: '0ms', size: 12 },
  { top: '30%', left: '44%', delay: '800ms', size: 9 },
  { top: '16%', left: '72%', delay: '1500ms', size: 10 },
  { top: '62%', left: '56%', delay: '400ms', size: 8 },
  { top: '72%', left: '84%', delay: '1100ms', size: 11 },
  { top: '48%', left: '28%', delay: '1900ms', size: 7 },
];

function ClosingCall(): JSX.Element {
  return (
    <section className="bg-surface-primary py-3xl">
      <div className="mx-auto max-w-content px-md sm:px-lg">
        <div className="relative overflow-hidden rounded-lg bg-accent p-lg text-white sm:p-2xl">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{ background: 'radial-gradient(circle at 0% 0%, rgba(255, 255, 255, 0.15), transparent 55%)' }}
          />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {PANEL_SPARKLES.map((sparkle, index) => (
              <span
                key={index}
                className="landing-twinkle absolute select-none text-white/70"
                style={{
                  top: sparkle.top,
                  left: sparkle.left,
                  animationDelay: sparkle.delay,
                  fontSize: `${sparkle.size}px`,
                }}
              >
                ✦
              </span>
            ))}
          </div>

          <div className="relative z-10 lg:max-w-[62%]">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-white">
              Pick your first two familiars
            </h2>
            <p className="mt-sm max-w-[60ch] font-body text-base leading-relaxed text-white/85">
              It runs in your browser. No download.
            </p>
            <div className="mt-lg">
              <Link
                to="/play/game"
                className="inline-block rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-accent"
              >
                <Button
                  variant="secondary"
                  size="lg"
                  tabIndex={-1}
                  className="!bg-white !text-accent hover:!bg-white/90"
                >
                  Start playing
                </Button>
              </Link>
            </div>
          </div>

          <div aria-hidden="true" className="absolute bottom-0 right-6 z-10 hidden translate-y-4 items-end lg:flex">
            {LINE_UP.map((id, index) => (
              <img
                key={id}
                src={portraitFor(id)}
                alt=""
                width={256}
                height={256}
                loading="lazy"
                decoding="async"
                style={{ animationDelay: `${index * 0.35}s` }}
                className={`animate-float h-[130px] w-[130px] object-contain ${index > 0 ? '-ml-[28px]' : ''}`}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export default ClosingCall;
