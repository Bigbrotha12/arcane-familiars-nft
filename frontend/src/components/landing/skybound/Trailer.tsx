import { useEffect, useRef, useState } from 'react';
import { buttonClassName } from '@/components/ui/Button';
import trailerUrl from '@/assets/landing/skybound/trailer.mp4';
import posterUrl from '@/assets/landing/skybound/trailer-poster.webp';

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

function Trailer(): JSX.Element {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [inView, setInView] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [mode, setMode] = useState<'auto' | 'playing' | 'paused'>('auto');
  const [muted, setMuted] = useState(true);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { threshold: 0.5 }
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!inView || mode === 'paused' || (mode === 'auto' && reducedMotion)) {
      video.pause();
      return;
    }
    void video.play().catch(() => setIsPlaying(false));
  }, [inView, reducedMotion, mode]);

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      setMode('playing');
    } else {
      setMode('paused');
      video.pause();
    }
  }

  function toggleSound() {
    const video = videoRef.current;
    if (!video) return;
    // Turning the sound on starts the story over, so nobody joins the music halfway.
    if (muted) {
      video.currentTime = 0;
      setMode('playing');
    }
    setMuted(!muted);
  }

  return (
    <section id="trailer" className="relative z-10 scroll-mt-24 md:-mt-20">
      <div className="mx-auto max-w-content px-md sm:px-lg">
        <figure className="overflow-hidden rounded-lg bg-surface-card p-2 shadow-card-hover ring-1 ring-border sm:p-2.5">
          <div className="relative overflow-hidden rounded-md bg-text-primary">
            <video
              ref={videoRef}
              className="block aspect-video w-full cursor-pointer object-cover"
              poster={posterUrl}
              width={960}
              height={540}
              muted={muted}
              loop
              playsInline
              preload="none"
              aria-label="Trailer for Arcane Familiars"
              onClick={togglePlayback}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
            >
              <source src={trailerUrl} type="video/mp4" />
            </video>

            <button
              type="button"
              onClick={togglePlayback}
              aria-label={isPlaying ? 'Pause trailer' : 'Play trailer'}
              className="absolute bottom-3 right-3 flex h-11 w-11 items-center justify-center rounded-full bg-surface-primary/95 text-text-primary shadow-card transition-all duration-150 ease-out hover:-translate-y-[1px] hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-text-primary"
            >
              {isPlaying ? (
                <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor">
                  <rect x="5" y="4" width="3.5" height="12" rx="1" />
                  <rect x="11.5" y="4" width="3.5" height="12" rx="1" />
                </svg>
              ) : (
                <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor">
                  <path d="M6 4.2v11.6a.8.8 0 0 0 1.2.7l9.4-5.8a.8.8 0 0 0 0-1.4L7.2 3.5A.8.8 0 0 0 6 4.2z" />
                </svg>
              )}
            </button>
          </div>
        </figure>
        <div className="mt-sm flex flex-wrap items-center justify-center gap-x-md gap-y-2">
          <p className="font-body text-sm text-text-secondary">All footage is from the game.</p>
          <button type="button" onClick={toggleSound} className={buttonClassName('secondary', 'sm')}>
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor">
              <path d="M3 7.5h3L10 4v12l-4-3.500H3z" />
              {muted ? (
                <path d="M12.5 8l4 4m0-4l-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              ) : (
                <path
                  d="M12.5 7.500a3.5 3.5 0 0 1 0 5M14.8 5.300a6.6 6.6 0 0 1 0 9.4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              )}
            </svg>
            {muted ? 'Play with sound' : 'Sound off'}
          </button>
        </div>
      </div>
    </section>
  );
}

export default Trailer;
