import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Affinity, AREAS, FAMILIARS } from '@arcane-familiars/game-logic';
import AffinityChip from '@/components/game/hud/AffinityChip';
import RarityPill from '@/components/landing/RarityPill';
import { HERO_FAMILIARS, homeAreaOf } from '@/components/landing/landingData';
import Button from '@/components/ui/Button';

const STAT_ROWS = [
  { key: 'hp', label: 'HP', max: 150 },
  { key: 'attack', label: 'Attack', max: 100 },
  { key: 'defense', label: 'Defense', max: 100 },
  { key: 'arcane', label: 'Arcane', max: 100 },
  { key: 'speed', label: 'Speed', max: 100 },
] as const;

const ALL_FAMILIARS = Object.values(FAMILIARS);
const PLAYABLE_COUNT = ALL_FAMILIARS.filter((item) => !item.isBoss).length;
const BOSS_COUNT = ALL_FAMILIARS.length - PLAYABLE_COUNT;

const HERO_SPARKLES = [
  { top: '8%', left: '5%', delay: '0ms', size: 11, color: '#7C5CFC' },
  { top: '22%', left: '46%', delay: '700ms', size: 8, color: '#F472B6' },
  { top: '12%', left: '78%', delay: '1200ms', size: 12, color: '#FBBF24' },
  { top: '38%', left: '92%', delay: '400ms', size: 9, color: '#7C5CFC' },
  { top: '52%', left: '10%', delay: '1600ms', size: 11, color: '#F472B6' },
  { top: '64%', left: '52%', delay: '900ms', size: 8, color: '#FBBF24' },
  { top: '78%', left: '30%', delay: '200ms', size: 10, color: '#7C5CFC' },
  { top: '84%', left: '72%', delay: '1400ms', size: 9, color: '#F472B6' },
  { top: '44%', left: '66%', delay: '1800ms', size: 7, color: '#FBBF24' },
  { top: '28%', left: '22%', delay: '1100ms', size: 8, color: '#7C5CFC' },
];

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;

    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return reduced;
}

function Hero(): JSX.Element {
  const [selectedId, setSelectedId] = useState(HERO_FAMILIARS[0].id);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [stageHovered, setStageHovered] = useState(false);
  const [stageFocused, setStageFocused] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const stripRef = useRef<HTMLDivElement>(null);
  const thumbRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const foundIndex = HERO_FAMILIARS.findIndex((item) => item.id === selectedId);
  const selectedIndex = foundIndex < 0 ? 0 : foundIndex;
  const selected = HERO_FAMILIARS[selectedIndex];
  const familiar = FAMILIARS[selected.id];
  const homeArea = AREAS[homeAreaOf(selected.id)];

  useEffect(() => {
    if (!autoAdvance || stageHovered || stageFocused || reducedMotion) return;

    const timer = window.setInterval(() => {
      setSelectedId((current) => {
        const index = HERO_FAMILIARS.findIndex((item) => item.id === current);
        return HERO_FAMILIARS[(index + 1) % HERO_FAMILIARS.length].id;
      });
    }, 5000);

    return () => window.clearInterval(timer);
  }, [autoAdvance, stageHovered, stageFocused, reducedMotion]);

  useEffect(() => {
    const strip = stripRef.current;
    const thumb = thumbRefs.current[selectedId];
    if (!strip || !thumb) return;

    const stripRect = strip.getBoundingClientRect();
    const thumbRect = thumb.getBoundingClientRect();
    const centered = strip.scrollLeft + (thumbRect.left - stripRect.left) - (strip.clientWidth - thumbRect.width) / 2;
    strip.scrollLeft = Math.max(0, centered);
  }, [selectedId]);

  function selectFamiliar(id: string) {
    setAutoAdvance(false);
    setSelectedId(id);
  }

  function stepFamiliar(direction: -1 | 1) {
    setAutoAdvance(false);
    setSelectedId((current) => {
      const index = HERO_FAMILIARS.findIndex((item) => item.id === current);
      return HERO_FAMILIARS[(index + direction + HERO_FAMILIARS.length) % HERO_FAMILIARS.length].id;
    });
  }

  return (
    <section className="relative overflow-hidden bg-surface-primary">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 -top-28 h-[420px] w-[420px] rounded-full bg-accent-light blur-3xl" />
        <div className="absolute -right-24 top-[8%] h-[360px] w-[360px] rounded-full bg-pink/15 blur-3xl" />
        <div className="absolute -bottom-32 left-[30%] h-[420px] w-[420px] rounded-full bg-yellow/15 blur-3xl" />
        {HERO_SPARKLES.map((sparkle, index) => (
          <span
            key={index}
            className="landing-twinkle absolute select-none"
            style={{
              top: sparkle.top,
              left: sparkle.left,
              animationDelay: sparkle.delay,
              fontSize: `${sparkle.size}px`,
              color: sparkle.color,
            }}
          >
            ✦
          </span>
        ))}
      </div>

      <div className="relative mx-auto max-w-content px-md py-2xl sm:px-lg lg:py-3xl">
        <div className="grid items-center gap-2xl lg:grid-cols-12 lg:gap-lg">
          <div className="lg:col-span-5">
            <span
              className="landing-rise inline-flex items-center gap-1.5 rounded-full bg-accent-light px-3 py-1 font-body text-[0.8rem] font-medium text-accent"
              style={{ animationDelay: '0ms' }}
            >
              <span aria-hidden="true">✦</span>
              {PLAYABLE_COUNT} familiars · {BOSS_COUNT} bosses
            </span>

            <h1
              className="landing-rise mt-md font-display text-5xl font-semibold leading-[1.05] text-text-primary lg:text-6xl"
              style={{ animationDelay: '60ms' }}
            >
              Collect. Battle.{' '}
              <span className="inline-block bg-gradient-to-r from-accent to-pink bg-clip-text text-transparent">
                Bond.
              </span>
            </h1>

            <p
              className="landing-rise mt-md max-w-[60ch] font-body text-base leading-relaxed text-text-secondary"
              style={{ animationDelay: '80ms' }}
            >
              Summon familiars, take two of them into a dungeon, and bring back loot and new companions.
            </p>

            <div
              className="landing-rise mt-lg flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center"
              style={{ animationDelay: '160ms' }}
            >
              <Link
                to="/play/game"
                className="inline-block shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
              >
                <Button size="lg" tabIndex={-1}>
                  Start playing
                </Button>
              </Link>
              <Link
                to="/app/collection"
                className="inline-block shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
              >
                <Button variant="secondary" size="lg" tabIndex={-1}>
                  Browse the codex
                </Button>
              </Link>
            </div>

            <p
              className="landing-rise mt-md max-w-[60ch] font-body text-sm text-text-muted"
              style={{ animationDelay: '160ms' }}
            >
              Free to play in your browser. Sign up with email to save progress.
            </p>
          </div>

          <div
            className="landing-rise relative min-w-0 lg:col-span-7"
            style={{ animationDelay: '240ms' }}
            onMouseEnter={() => setStageHovered(true)}
            onMouseLeave={() => setStageHovered(false)}
            onFocusCapture={() => setStageFocused(true)}
            onBlurCapture={(event) => {
              const next = event.relatedTarget;
              if (!(next instanceof Node) || !event.currentTarget.contains(next)) setStageFocused(false);
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent-light blur-3xl"
            />

            <div className="relative">
              <div className="relative mx-auto aspect-[4/3] w-full max-w-[560px] overflow-hidden rounded-lg border border-border shadow-card-hover">
                {HERO_FAMILIARS.map((item) => (
                  <img
                    key={item.id}
                    src={item.backdrop}
                    alt=""
                    width={640}
                    height={480}
                    decoding="async"
                    className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-[400ms] ease-out ${
                      item.id === selected.id ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                ))}

                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[35%] bg-gradient-to-t from-surface-primary to-transparent"
                />

                <div className="absolute inset-x-0 bottom-0 flex justify-center">
                  <div key={selected.id} className="landing-pop-in relative w-[240px] max-w-[60%] sm:max-w-none">
                    <div
                      aria-hidden="true"
                      className="absolute bottom-1 left-1/2 h-4 w-3/4 -translate-x-1/2 rounded-full bg-text-primary/25 blur-md"
                    />
                    <img
                      src={selected.portrait}
                      alt={familiar.name}
                      width={256}
                      height={256}
                      decoding="async"
                      className="animate-float relative h-auto w-full"
                    />
                  </div>
                </div>
              </div>

              <div className="relative z-10 mx-auto -mt-6 w-[92%] rounded-lg border border-border bg-surface-card p-lg shadow-card">
                <span
                  aria-hidden="true"
                  className="absolute right-md top-md font-mono text-xs tabular-nums text-text-muted"
                >
                  {selectedIndex + 1} / {HERO_FAMILIARS.length}
                </span>

                <div className="flex flex-wrap items-center gap-2 pr-12">
                  <p className="font-display text-[1.5rem] font-semibold leading-tight text-text-primary">
                    {familiar.name}
                  </p>
                  <AffinityChip affinity={Affinity[familiar.affinity]} size="sm" unscaled />
                  <RarityPill rarity={familiar.rarity} />
                </div>

                <p className="mt-sm font-body text-base leading-relaxed text-text-secondary">{familiar.description}</p>

                <p className="mt-xs font-body text-sm text-text-muted">Found in {homeArea.name}</p>

                <div className="mt-md grid gap-sm sm:grid-cols-2 sm:gap-x-lg">
                  {STAT_ROWS.map((row) => {
                    const value = familiar.stats[row.key];
                    const percent = Math.min(100, (value / row.max) * 100);
                    return (
                      <div
                        key={row.key}
                        className={`flex items-center gap-2 ${row.key === 'hp' ? 'sm:col-span-2' : ''}`}
                      >
                        <span className="w-16 shrink-0 font-body text-[0.85rem] font-medium text-text-secondary">
                          {row.label}
                        </span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-alt">
                          <div
                            className={`h-full rounded-full transition-[width] duration-[400ms] ease-out ${
                              row.key === 'hp' ? 'bg-teal' : 'bg-accent'
                            }`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <span className="w-8 shrink-0 text-right font-mono text-xs tabular-nums text-text-primary">
                          {value}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-lg flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  aria-label="Previous familiar"
                  onClick={() => stepFamiliar(-1)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface-card text-text-secondary shadow-card transition-colors duration-150 ease-out hover:bg-surface-alt hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 20 20"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12.5 5 7.5 10l5 5" />
                  </svg>
                </button>

                <div className="relative min-w-0 flex-1">
                  <div
                    ref={stripRef}
                    className="flex snap-x gap-2 overflow-x-auto px-6 py-1.5 [mask-image:linear-gradient(to_right,transparent,#000_20px,#000_calc(100%-20px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    {HERO_FAMILIARS.map((item) => {
                      const isSelected = item.id === selected.id;
                      const name = FAMILIARS[item.id].name;
                      return (
                        <button
                          key={item.id}
                          ref={(node) => {
                            thumbRefs.current[item.id] = node;
                          }}
                          type="button"
                          aria-pressed={isSelected}
                          aria-label={`Show ${name}`}
                          onClick={() => selectFamiliar(item.id)}
                          className={`flex h-11 w-11 shrink-0 snap-center items-center justify-center overflow-hidden rounded-full border border-border bg-surface-card transition-transform duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary sm:h-14 sm:w-14 ${
                            isSelected
                              ? 'ring-2 ring-accent ring-offset-2 ring-offset-surface-primary'
                              : 'hover:-translate-y-0.5'
                          }`}
                        >
                          <img
                            src={item.portrait}
                            alt=""
                            width={256}
                            height={256}
                            decoding="async"
                            className="h-[34px] w-[34px] object-contain sm:h-11 sm:w-11"
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Next familiar"
                  onClick={() => stepFamiliar(1)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface-card text-text-secondary shadow-card transition-colors duration-150 ease-out hover:bg-surface-alt hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 20 20"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m7.5 5 5 5-5 5" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Hero;
