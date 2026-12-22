import { Link } from 'react-router-dom';
import Nav from '@/components/layout/Nav';
import Footer from '@/components/layout/Footer';
import Hero from '@/components/landing/Hero';
import FamiliarCodex from '@/components/landing/FamiliarCodex';
import Areas from '@/components/landing/Areas';
import HowItWorks from '@/components/landing/HowItWorks';
import BattlePreview from '@/components/landing/BattlePreview';
import ClosingCall from '@/components/landing/ClosingCall';

export default function ClassicPage(): JSX.Element {
  return (
    <div className="flex min-h-screen flex-col bg-surface-primary">
      <Nav />

      <main>
        <Hero />
        <FamiliarCodex />
        <Areas />
        <HowItWorks />
        <BattlePreview />
        <ClosingCall />
        <div className="border-t border-border bg-surface-primary py-lg">
          <div className="mx-auto max-w-content px-md sm:px-lg">
            <p className="font-body text-sm text-text-secondary">
              Curious about every familiar?{' '}
              <Link
                to="/app/collection"
                className="rounded-sm font-medium text-accent-hover underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
              >
                Browse the full codex
              </Link>
              . Looking for the 3D game?{' '}
              <a
                href="/skybound/"
                className="rounded-sm font-medium text-accent-hover underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
              >
                Play Skybound Meadow
              </a>
              .
            </p>
          </div>
        </div>
      </main>

      <Footer />

      {import.meta.env.DEV && (
        <Link
          to="/preview"
          className="fixed bottom-4 right-4 rounded-md bg-accent/80 px-3 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-sm transition-all hover:bg-accent hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
        >
          Preview UI
        </Link>
      )}
    </div>
  );
}
