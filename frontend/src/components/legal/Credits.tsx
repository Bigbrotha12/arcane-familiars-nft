interface Credit {
  work: string;
  author: string;
  source: string;
  license: string;
  licenseUrl: string;
  usedFor: string;
}

const MIT = 'https://opensource.org/license/mit';
const OFL = 'https://openfontlicense.org/';

// Keep in sync with docs/assets/CREDITS.md.
const THIRD_PARTY: Credit[] = [
  {
    work: 'three.js',
    author: 'three.js authors',
    source: 'https://threejs.org',
    license: 'MIT',
    licenseUrl: MIT,
    usedFor: '3D rendering in Skybound Meadow',
  },
  {
    work: 'qr',
    author: 'Paul Miller',
    source: 'https://github.com/paulmillr/qr',
    license: 'MIT',
    licenseUrl: MIT,
    usedFor: 'QR codes in save pictures',
  },
  {
    work: 'FluidR3 GM soundfont',
    author: 'Frank Wen',
    source: 'https://github.com/pianobooster/fluid-soundfont',
    license: 'MIT',
    licenseUrl: MIT,
    usedFor: 'Rendering the Skybound Meadow music',
  },
  {
    work: 'Fredoka, DM Sans and JetBrains Mono',
    author: 'their respective authors',
    source: 'https://fonts.google.com/',
    license: 'SIL Open Font License 1.1',
    licenseUrl: OFL,
    usedFor: 'Game and site typefaces',
  },
];

const linkClass = 'text-accent-hover underline-offset-2 hover:underline';

function CreditList({ items }: { items: Credit[] }) {
  return (
    <ul className="space-y-3">
      {items.map((c) => (
        <li key={c.source + c.work}>
          <a href={c.source} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {c.work}
          </a>{' '}
          by {c.author}, licensed{' '}
          <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {c.license}
          </a>
          <span className="block text-sm text-text-secondary">{c.usedFor}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Credits() {
  return (
    <div className="max-w-content mx-auto px-lg py-xl">
      <h1 className="text-3xl font-display font-semibold text-text-primary mb-6">Credits</h1>
      <div className="space-y-10 font-body text-text-secondary leading-relaxed">
        <section>
          <h2 className="text-2xl font-display font-semibold text-text-primary mb-3">
            Arcane Familiars: Skybound Meadow
          </h2>
          <p>
            Code, 3D models, world, effects, music composition, sound effects and familiar portraits were made for this
            game.
          </p>
        </section>

        <section>
          <h2 className="text-2xl font-display font-semibold text-text-primary mb-3">Third-party material</h2>
          <CreditList items={THIRD_PARTY} />
        </section>
      </div>
    </div>
  );
}
