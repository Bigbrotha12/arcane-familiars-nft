import guardian from '@/assets/landing/skybound/guardian.webp';
import moonthief from '@/assets/landing/skybound/moonthief.webp';
import queen from '@/assets/landing/skybound/queen.webp';
import reader from '@/assets/landing/skybound/reader.webp';
import titan from '@/assets/landing/skybound/titan.webp';
import warden from '@/assets/landing/skybound/warden.webp';
import { ISLET_PATH, JOURNEY_STEPS } from './skyboundData';

function Journey(): JSX.Element {
  return (
    <section id="journey" className="bg-surface-primary py-3xl">
      <div className="mx-auto max-w-content px-md sm:px-lg">
        <div className="grid items-center gap-2xl lg:grid-cols-12 lg:gap-xl">
          <div className="lg:col-span-6">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
              Five islets, from home to the Guardian.
            </h2>
            <ol className="relative mt-lg space-y-lg">
              <li aria-hidden="true" className="absolute bottom-5 left-4 top-5 w-0.5 list-none bg-border" />
              {JOURNEY_STEPS.map((step, index) => (
                <li key={step.title} className="relative flex gap-md">
                  <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-hover font-display text-sm font-semibold text-white">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-display text-[1.2rem] font-semibold leading-tight text-text-primary">
                      {step.title}
                    </h3>
                    <p className="mt-1 max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
                      {step.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-lg flex flex-wrap items-center gap-x-2 gap-y-1 font-body text-sm text-text-secondary">
              {ISLET_PATH.map((name, index) => (
                <span key={name} className="inline-flex items-center gap-2">
                  {index > 0 && (
                    <span aria-hidden="true" className="text-text-secondary">
                      &rarr;
                    </span>
                  )}
                  <span>{name}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6">
            <img
              src={guardian}
              alt="The Meadow Guardian, a blighted purple stag, on its glowing arena"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full rounded-lg border border-border shadow-card-hover"
            />
          </div>
        </div>

        <div className="mt-3xl grid items-center gap-2xl lg:grid-cols-12 lg:gap-xl">
          <div className="lg:order-last lg:col-span-6">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
              Then down, into the Crystal Caves.
            </h2>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              Someone put the lights out down there. Touch a crystal to wake it, and your element reactions echo from
              it. Light all four at once and the whole cavern answers.
            </p>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              Three more wild familiars live in the dark: Driftshell, Geodig and Pingwing. At the bottom waits the Cave
              Warden.
            </p>
          </div>
          <div className="lg:col-span-6">
            <img
              src={warden}
              alt="The Cave Warden, a huge armoured guardian covered in crystals, in a dark blue cavern"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full rounded-lg border border-border shadow-card-hover"
            />
          </div>
        </div>

        <div className="mt-3xl grid items-center gap-2xl lg:grid-cols-12 lg:gap-xl">
          <div className="lg:col-span-6">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
              Below the caves, Ember Hollow burns.
            </h2>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              The ground is half lava. Mix two elements beside a pool and it hardens to glass. Do it again and the glass
              shatters under whoever is standing on it.
            </p>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              Foxfire, Basaltusk and Kettletoad can be tamed here. The Ember Titan drinks from the pools to grow
              stronger, so cool them before he gets there.
            </p>
          </div>
          <div className="lg:col-span-6">
            <img
              src={titan}
              alt="The Ember Titan, a hulking furnace guardian with a crown of flame, beside a pool of lava"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full rounded-lg border border-border shadow-card-hover"
            />
          </div>
        </div>

        <div className="mt-3xl grid items-center gap-2xl lg:grid-cols-12 lg:gap-xl">
          <div className="lg:order-last lg:col-span-6">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
              High above, Frostpeak Summit stands still.
            </h2>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              Even the snowflakes have stopped in the air. Mix two elements and your target freezes into a block of ice.
              Hit it twice and it slides off to bowl over the rest.
            </p>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              Glinthare, Hushowl and Mammoss live up here. The Queen of Frostpeak raises sentinels of ice around her, so
              send them sliding into her crown.
            </p>
          </div>
          <div className="lg:col-span-6">
            <img
              src={queen}
              alt="The Queen of Frostpeak, a floating ice spirit with a tall crown, facing Cinder Kit on the frozen lake between two sentinels"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full rounded-lg border border-border shadow-card-hover"
            />
          </div>
        </div>

        <div className="mt-3xl grid items-center gap-2xl lg:grid-cols-12 lg:gap-xl">
          <div className="lg:col-span-6">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
              Between the roots, the Shadow Forest has lost its moon.
            </h2>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              Mix two elements and a pool of shade opens. Step inside and nobody can see you. Wait until the eyes around
              you are open, then strike: the first hit from the shade is a big one.
            </p>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              Duskpaw, Lunadust and Briarfang hunt here. The Moonthief carries the moon between his horns and looks for
              you by its light, so hide well.
            </p>
          </div>
          <div className="lg:col-span-6">
            <img
              src={moonthief}
              alt="The Moonthief, a tall masked spirit with the moon between its horns, behind Cinder Kit, who is stepping into a pool of shade"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full rounded-lg border border-border shadow-card-hover"
            />
          </div>
        </div>

        <div className="mt-3xl grid items-center gap-2xl lg:grid-cols-12 lg:gap-xl">
          <div className="lg:order-last lg:col-span-6">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
              At the very bottom, the Sunken Archive keeps the story.
            </h2>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              Every element reaction writes a word on your page. Three words make a spell, and the last word decides
              which one.
            </p>
            <p className="mt-md max-w-[52ch] font-body text-base leading-relaxed text-text-secondary">
              Quillcoil, Glyphstone and Foldwing keep the shelves. The Reader fell asleep one line before the end, and
              what he reads comes true. Every word you write strikes out one of his.
            </p>
          </div>
          <div className="lg:col-span-6">
            <img
              src={reader}
              alt="The Reader, a sleeping giant in a blue hooded robe, reads three glowing words from his book in front of Cinder Kit"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full rounded-lg border border-border shadow-card-hover"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

export default Journey;
