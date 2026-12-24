import { useState } from 'react';
import { codex, familiar, percentMore, type PlacePage } from './codex';
import { Facts, FamiliarLink } from './bits';
import GroundPlan from './GroundPlan';
import { GUARDIAN_MOTIONS, GUARDIAN_REACH } from './guardianMotions';
import { useMarks } from './hooks';
import Plate from './Plate';

function Guardian({ place }: { place: PlacePage }): JSX.Element {
  const marks = useMarks();
  const [peeked, setPeeked] = useState(false);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const { guardian } = place;
  const freed = marks?.freed.has(place.id) ?? false;
  const open = freed || peeked;
  const held = chosen ?? !freed;

  if (!open)
    return (
      <section className="cx-guardian" data-hidden>
        <img src={guardian.portrait} alt="Dark outline of the guardian" width={256} height={256} />
        <div>
          <h2>The guardian</h2>
          <p>
            Something large is asleep at the end of this place. You have not freed it yet, so these pages are folded
            shut.
          </p>
          <button type="button" className="cx-chip" onClick={() => setPeeked(true)}>
            Show anyway
          </button>
        </div>
      </section>
    );

  return (
    <section className="cx-guardian-open">
      <div className="cx-guardian cx-guardian-live">
        <Plate
          page={{ ...guardian, reach: GUARDIAN_REACH[guardian.id] }}
          motions={GUARDIAN_MOTIONS[guardian.id]}
          held={held}
          extra={
            <button type="button" className="cx-chip" aria-pressed={held} onClick={() => setChosen(!held)}>
              Under the blight
            </button>
          }
        />
        <div>
          <h2>{guardian.name}</h2>
          {freed && <p className="cx-freed">Freed by you</p>}
          <p className="cx-voice">{guardian.intro}</p>
          <p>
            <b className="cx-number">{guardian.health}</b> health
          </p>
          <h3>How to win</h3>
          <p>{guardian.weakness}</p>
          <h3>As its health drops</h3>
          <ul className="cx-phases">
            {guardian.phases.map((p) => (
              <li key={p.at}>
                <b className="cx-number">{p.at}%</b>
                <span>{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <h3>What it does, and what you do</h3>
      <ul className="cx-attacks">
        {guardian.attacks.map((a) => (
          <li key={a.id}>
            <div>
              <h4>{a.name}</h4>
              <p>{a.looks}</p>
              <p>
                <strong>{a.answer}</strong>
              </p>
              <Facts facts={a.facts} />
            </div>
            {a.diagram && <GroundPlan diagram={a.diagram} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Places({ place }: { place: PlacePage }): JSX.Element {
  return (
    <article className="cx-sheet cx-single cx-place" data-place={place.id}>
      <header className="cx-name">
        <h1 tabIndex={-1}>{place.name}</h1>
        <p className="cx-voice">{place.intro}</p>
      </header>
      <section>
        <h2>What the ground does</h2>
        <ul className="cx-rules">
          {place.rules.map((r) => (
            <li key={r.title}>
              <div>
                <h3>{r.title}</h3>
                <p>{r.text}</p>
              </div>
              <Facts facts={r.facts} />
            </li>
          ))}
        </ul>
      </section>
      <div className="cx-pair">
        <section>
          <h2>Who lives here</h2>
          <ul className="cx-natives">
            {place.natives.map((id) => (
              <li key={id}>
                <FamiliarLink page={familiar(id)} />
              </li>
            ))}
          </ul>
        </section>
        {place.curios.length > 0 && (
          <section>
            <h2>Curios</h2>
            <p>Stand beside one and hold the tame button. You never have to.</p>
            <dl className="cx-curios">
              {place.curios.map((c) => (
                <div key={c.id}>
                  <dt>{c.name}</dt>
                  <dd>
                    <span>{c.where}.</span> {c.text}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>
      <section>
        <h2>Who you will meet</h2>
        <p>Counted over all the waves of an arena.</p>
        {place.enemyHealth !== 1 && (
          <p>Everyone here has {percentMore(place.enemyHealth)}% more health than their own page says.</p>
        )}
        <ol className="cx-islets">
          {place.islets.map((islet) => (
            <li key={islet.name}>
              <h3>{islet.name}</h3>
              <ul>
                {islet.foes.map((f) => (
                  <li key={f.id}>
                    <b className="cx-number">{f.count}</b>
                    <FamiliarLink page={familiar(f.id)} />
                    {f.elites > 0 && <small>{f.elites === f.count ? 'elite' : `${f.elites} elite`}</small>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <p className="cx-aside">
          Elites have a gold outline and {percentMore(codex.eliteHealth)}% more health. Some know one more trick.
        </p>
      </section>
      <Guardian key={place.id} place={place} />
    </article>
  );
}

export default Places;
