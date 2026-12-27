import { Link } from 'react-router-dom';
import {
  ELEMENTS,
  amount,
  codex,
  comboPath,
  type AbilityPage,
  type AllyPage,
  type FamiliarPage,
  type StageId,
  type WildPage,
} from './codex';
import { Drawing, Facts, Gem, Tick, inkOf } from './bits';
import GroundPlan from './GroundPlan';
import { useMarks } from './hooks';
import Plate, { familiarMotions } from './Plate';
import StatLines from './StatLines';
import TimeRail from './TimeRail';

const place = (id: StageId) => codex.places.find((p) => p.id === id)!;

/** Metres to leave room for, where wings reach further than the head. */
const WING_ROOM: Partial<Record<FamiliarPage['id'], number>> = { lunadust: 2.15, foldwing: 2.3 };

function Ability({ ability }: { ability: AbilityPage }): JSX.Element {
  return (
    <section className="cx-leaf cx-ability">
      <header>
        <Drawing className="cx-ability-icon" svg={ability.icon} />
        <h2>{ability.name}</h2>
        <kbd aria-label={`${ability.slot} key`}>{ability.slot}</kbd>
      </header>
      <p>{ability.description}</p>
      <p>{ability.detail}</p>
      <div className="cx-ability-work">
        <GroundPlan diagram={ability.diagram} />
        <Facts facts={ability.facts} />
      </div>
    </section>
  );
}

function Charged({ charged, note }: { charged: FamiliarPage['charged'][number]; note: string }): JSX.Element {
  return (
    <section className="cx-leaf cx-ability">
      <header>
        <h2>{charged.name}</h2>
      </header>
      <p>{charged.description}</p>
      <p>{note}</p>
      <div className="cx-ability-work">
        <GroundPlan diagram={charged.diagram} />
        <Facts facts={charged.facts} />
      </div>
    </section>
  );
}

function Attack({ page }: { page: FamiliarPage }): JSX.Element {
  const { attack } = page;
  const noun = attack.kind === 'melee' ? 'Swing' : 'Shot';
  return (
    <section className="cx-leaf cx-attack">
      <h2>Attack</h2>
      <p>{attack.description}</p>
      <TimeRail attack={attack} noun={noun} />
      {attack.damageNote && <p className="cx-aside">{attack.damageNote}</p>}
      <div className="cx-ability-work">
        <GroundPlan diagram={attack.diagram} />
        <Facts facts={attack.facts} />
      </div>
      <p className="cx-key">
        One square is one metre, seen from above.{' '}
        <span>
          <i data-who="self" /> {page.name}
        </span>{' '}
        <span>
          <i data-who="foe" /> an enemy
        </span>
      </p>
    </section>
  );
}

function Partners({ page }: { page: FamiliarPage }): JSX.Element {
  const marks = useMarks();
  return (
    <section>
      <h2>Combos</h2>
      <p>
        Hit an enemy with {codex.elements[page.element].label.toLowerCase()}, swap within {amount(codex.markSeconds)}{' '}
        seconds and hit it again with another element.
      </p>
      <ul className="cx-partners">
        {ELEMENTS.filter((el) => el !== page.element).map((el) => {
          const combo = codex.combos.find((c) => c.elements.includes(el) && c.elements.includes(page.element))!;
          return (
            <li key={el} style={inkOf(el)}>
              <Gem element={el} />
              <span>with {codex.elements[el].label.toLowerCase()}</span>
              <Link to={comboPath(combo.elements)}>{combo.name}</Link>
              {marks?.combos.has(combo.id) && <Tick label="Found" />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Bench({ page }: { page: FamiliarPage }): JSX.Element {
  const helpful = codex.powers.filter((p) => p.helps?.includes(page.id)).length;
  return (
    <section>
      <h2>When you play someone else</h2>
      <p>On your team it rests at the back, and lands with a small burst when you swap it in.</p>
      <Facts facts={codex.bench} />
      <p className="cx-aside">
        <Link to={`/codex/powers?for=${page.slug}`}>
          {helpful > 0 ? `${helpful} power-ups made for ${page.name}` : `Power-ups that help ${page.name}`}
        </Link>
      </p>
    </section>
  );
}

function Wild({ wild }: { wild: WildPage }): JSX.Element {
  const { found, fights, answer, facts } = wild;
  return (
    <section>
      <h2>In the wild</h2>
      <p>{fights}</p>
      <p>{answer}</p>
      <Facts facts={facts} />
      <h3>Where to find it</h3>
      <ul className="cx-found">
        {found.map((f) => (
          <li key={f.stage}>
            <Link to={`/codex/places/${place(f.stage).slug}`}>{place(f.stage).name}</Link>
            <span>{f.islets.join(', ')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Taming({ page, ally }: { page: FamiliarPage; ally: AllyPage }): JSX.Element {
  return (
    <section>
      <h2>How to tame it</h2>
      <p>
        Bring its health down until it wavers and glows. Then stop hitting, stand beside it and hold the tame button. It
        wavers only once, so be ready.
      </p>
      <Facts facts={codex.taming} />
      <h3>For the rest of the run</h3>
      <p>
        A {page.name} you have just tamed also comes along and fights beside you. {ally.does}
      </p>
      <Facts facts={ally.facts} />
      {page.home && (
        <p>
          Taming another familiar sends it away, unless you have Kindred. If it is still at your side when you complete
          the stage, it comes home and you can pick it for your team.
        </p>
      )}
    </section>
  );
}

const list = (items: readonly (string | number)[]): string => `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

function Bond({ page }: { page: FamiliarPage }): JSX.Element {
  const { maxLevel, pointLevels, choiceLevel, pointValue, titles, winXp, arenaXp, lossMaxXp } = codex.bond;
  return (
    <section>
      <h2>Bond</h2>
      <p>
        Play {page.name} and it grows closer to you, up to bond level {maxLevel}. Winning a run brings it {winXp} XP. A
        lost run brings {arenaXp} XP for each arena you cleared, up to {lossMaxXp}.
      </p>
      <p>
        Levels {list(pointLevels)} each bring a point. A point makes its attack, defense, speed or arcane {pointValue}%
        better, and you can move points around between runs.
      </p>
      <p>
        From level {choiceLevel} on you choose which of its two charged attacks it fights with, {page.charged[0].name}{' '}
        or {page.charged[1].name}. You can change your mind before every run.
      </p>
      <p className="cx-aside">Titles: {list(titles.map((t) => `${t.name} at level ${t.level}`))}.</p>
    </section>
  );
}

function FamiliarSpread({ page }: { page: FamiliarPage }): JSX.Element {
  const marks = useMarks();
  const number = codex.familiars.indexOf(page) + 1;
  return (
    <article className="cx-sheet cx-spread" style={inkOf(page.element)}>
      <div className="cx-opening">
        <div className="cx-leaf cx-first">
          <header className="cx-name">
            <h1 tabIndex={-1}>{page.name}</h1>
            <p>
              <Gem element={page.element} /> {codex.elements[page.element].label}. {page.role}.{' '}
              {page.home ? `Home: ${place(page.home).name}.` : 'With you from the start.'}
            </p>
          </header>
          <Plate page={{ ...page, reach: WING_ROOM[page.id] }} motions={familiarMotions(page)}>
            {marks?.tamed.has(page.id) && (
              <p className="cx-stamp">
                <span>Befriended</span>
              </p>
            )}
          </Plate>
          <p className="cx-folio">
            Plate {number} of {codex.familiars.length}
          </p>
        </div>
        <div className="cx-leaf">
          <p className="cx-voice">{page.intro}</p>
          <h2 className="cx-stats-title">Among all {codex.familiars.length}</h2>
          <StatLines page={page} />
        </div>
      </div>
      <div className="cx-opening">
        <Attack page={page} />
        <div className="cx-leaf">
          <Partners page={page} />
          <Bench page={page} />
          <Bond page={page} />
        </div>
      </div>
      <div className="cx-opening">
        <Charged
          charged={page.charged[0]}
          note="Its charged attack: hold the attack, and let go once it glows. Any dodge, ability or swap drops the charge."
        />
        <Charged
          charged={page.charged[1]}
          note={`Its other charged attack, from bond level ${codex.bond.choiceLevel} on. Pick one of the two on the team screen.`}
        />
      </div>
      <div className="cx-opening">
        <Ability ability={page.abilities[0]} />
        <Ability ability={page.abilities[1]} />
      </div>
      {page.wild && page.ally && (
        <div className="cx-opening">
          <div className="cx-leaf">
            <Wild wild={page.wild} />
          </div>
          <div className="cx-leaf">
            <Taming page={page} ally={page.ally} />
          </div>
        </div>
      )}
    </article>
  );
}

export default FamiliarSpread;
