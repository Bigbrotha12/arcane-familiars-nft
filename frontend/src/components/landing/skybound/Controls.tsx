import { CONTROLS } from './skyboundData';

function Keycap({ children }: { children: string }) {
  return (
    <kbd className="inline-flex h-8 min-w-8 items-center justify-center rounded-sm border border-[#C9C3DA] border-b-[3px] bg-white px-2 font-mono text-xs font-semibold text-text-primary shadow-sm">
      {children}
    </kbd>
  );
}

function Controls(): JSX.Element {
  return (
    <section id="controls" className="bg-text-primary py-3xl text-[#F0EFFF]">
      <div className="mx-auto max-w-content px-md sm:px-lg">
        <div className="grid gap-2xl lg:grid-cols-12 lg:gap-xl">
          <div className="lg:col-span-5">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-white">
              Easy on a keyboard, a gamepad or a phone.
            </h2>
            <p className="mt-sm max-w-[46ch] font-body text-base leading-relaxed text-[#D9D6F5]">
              No mouse needed. The game aims for you, and a short tutorial on the first islet walks you through every
              move before the fights begin. Prefer to pick your own targets? Switch Aim to Manual in the pause menu.
            </p>
            <p className="mt-md max-w-[46ch] font-body text-sm leading-relaxed text-[#C9C5EE]">
              On a phone, turn it sideways: a thumb stick on the left, skills on the right, and you tap a familiar to
              swap.
            </p>
            <p className="mt-md max-w-[46ch] font-body text-sm leading-relaxed text-[#C9C5EE]">
              A gamepad works too: left stick to move, X to attack, A to dodge, LB and RB for abilities, Y to swap, B to
              tame and Start to pause.
            </p>
          </div>

          <dl className="grid gap-x-lg gap-y-4 sm:grid-cols-2 lg:col-span-7">
            {CONTROLS.map((row) => (
              <div key={row.action} className="flex items-start justify-between gap-3 border-b border-white/15 pb-3">
                <dt className="pt-1 font-body text-sm font-medium text-[#F0EFFF]">
                  {row.action}
                  {row.note && <span className="block font-body text-xs font-normal text-[#C9C5EE]">{row.note}</span>}
                </dt>
                <dd className="flex shrink-0 flex-wrap justify-end gap-1.5">
                  {row.keys.map((key) => (
                    <Keycap key={key}>{key}</Keycap>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

export default Controls;
