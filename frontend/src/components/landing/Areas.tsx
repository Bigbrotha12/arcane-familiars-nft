import { AREAS, FAMILIARS } from '@arcane-familiars/game-logic';
import { AREA_PAINTINGS, homeAreaOf, portraitFor } from '@/components/landing/landingData';

const FAMILIARS_BY_AREA: Record<string, string[]> = Object.fromEntries(
  Object.values(AREAS).map((area) => {
    const ids = new Set<string>([...area.encounterPool, area.baseFamiliar]);
    for (const familiar of Object.values(FAMILIARS)) {
      if (!familiar.isBoss && homeAreaOf(familiar.id) === area.id) ids.add(familiar.id);
    }
    return [area.id, [...ids].filter((id) => !FAMILIARS[id]?.isBoss)];
  })
);

function Areas(): JSX.Element {
  return (
    <section className="bg-surface-secondary py-3xl">
      <div className="mx-auto max-w-content px-md sm:px-lg">
        <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
          Six areas, each guarded by a boss
        </h2>
        <p className="mt-sm max-w-[60ch] font-body text-base leading-relaxed text-text-secondary">
          Every run goes room by room through one area. Clear it and the next one opens.
        </p>

        <div className="mt-xl grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-3">
          {Object.values(AREAS).map((area) => {
            const boss = FAMILIARS[area.bossId];
            const found = FAMILIARS_BY_AREA[area.id] ?? [];

            return (
              <article
                key={area.id}
                className="group flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface-card shadow-card transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-1 hover:shadow-card-hover"
              >
                <div className="relative">
                  <div className="relative aspect-[4/3] overflow-hidden">
                    <img
                      src={AREA_PAINTINGS[area.id]}
                      alt=""
                      width={640}
                      height={480}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-text-primary/60 to-transparent"
                    />
                    <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-text-primary">
                      Lv {area.levelRange[0]}–{area.levelRange[1]}
                    </span>
                  </div>

                  <div className="pointer-events-none absolute bottom-0 right-3 flex w-[38%] max-w-[128px] translate-y-[14%] flex-col items-center">
                    <span className="mb-1 rounded-full bg-pink px-2 py-0.5 font-body text-[0.7rem] font-semibold leading-tight text-text-primary shadow-sm">
                      Boss
                    </span>
                    <img
                      src={portraitFor(area.bossId)}
                      alt=""
                      width={256}
                      height={256}
                      loading="lazy"
                      decoding="async"
                      className="w-full drop-shadow-xl"
                    />
                  </div>
                </div>

                <div className="flex flex-1 flex-col p-lg pt-xl">
                  <h3 className="font-display text-[1.2rem] font-semibold leading-tight text-text-primary">
                    {area.name}
                  </h3>
                  <p className="mt-xs font-body text-[0.85rem] leading-relaxed text-text-secondary">
                    {area.description}
                  </p>
                  <p className="mt-sm font-body text-[0.85rem] text-text-secondary">
                    Boss: <span className="font-medium text-text-primary">{boss?.name}</span>
                  </p>

                  <div className="mt-md flex items-center">
                    <ul className="flex items-center" aria-hidden="true">
                      {found.map((id, index) => (
                        <li key={id} className={index > 0 ? '-ml-2' : ''}>
                          <img
                            src={portraitFor(id)}
                            alt=""
                            title={FAMILIARS[id]?.name}
                            width={256}
                            height={256}
                            loading="lazy"
                            decoding="async"
                            className="h-9 w-9 rounded-full border border-border bg-white object-contain p-0.5"
                          />
                        </li>
                      ))}
                    </ul>
                    <p className="sr-only">
                      Familiars found here: {found.map((id) => FAMILIARS[id]?.name).join(', ')}.
                    </p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default Areas;
