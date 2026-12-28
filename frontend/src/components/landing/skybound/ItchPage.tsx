import { buttonClassName } from '@/components/ui/Button';

const ITCH_PAGE = 'https://bigbrotha12.itch.io/arcane-familiars-first-journey';
const ITCH_WIDGET = 'https://itch.io/embed/5803691';

function ItchPage(): JSX.Element {
  return (
    <section className="border-t border-border bg-surface-primary" aria-labelledby="itch-heading">
      <div className="mx-auto flex max-w-content flex-col gap-lg px-md py-2xl sm:px-lg lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-[44ch]">
          <h2 id="itch-heading" className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
            We&apos;re on itch.io too
          </h2>
          <p className="mt-sm font-body text-base leading-relaxed text-text-secondary">
            Tell us who your favourite familiar is, follow along for news, or leave a tip if you like the game. Tips are
            optional and unlock nothing.
          </p>
        </div>

        {/* The widget has a fixed width, so narrow screens get a plain link. */}
        <iframe
          src={ITCH_WIDGET}
          title="Arcane Familiars: First Journey on itch.io"
          width={552}
          height={167}
          loading="lazy"
          className="hidden shrink-0 border-0 sm:block"
        />
        <a
          href={ITCH_PAGE}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClassName('secondary', 'lg', 'self-start sm:hidden')}
        >
          Visit us on itch.io
        </a>
      </div>
    </section>
  );
}

export default ItchPage;
