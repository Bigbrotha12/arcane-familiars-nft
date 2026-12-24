import { Link } from 'react-router-dom';
import LogoMark from '@/components/layout/LogoMark';
import PlayLink from '@/components/ui/PlayLink';

function Nav(): JSX.Element {
  return (
    <nav className="sticky top-0 z-40 border-b border-border bg-surface-primary/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-content items-center justify-between px-md py-3 sm:px-lg">
        <Link
          to="/"
          className="flex items-center gap-2 rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
        >
          <LogoMark />
          <span className="font-display text-xl font-semibold text-text-primary">Arcane Familiars</span>
        </Link>

        <div className="flex items-center gap-sm sm:gap-md">
          <Link
            to="/codex"
            className="rounded-sm px-2 py-2.5 font-body text-base font-semibold text-text-primary transition-colors hover:text-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
          >
            Codex
          </Link>
          <PlayLink size="sm">Play</PlayLink>
        </div>
      </div>
    </nav>
  );
}

export default Nav;
