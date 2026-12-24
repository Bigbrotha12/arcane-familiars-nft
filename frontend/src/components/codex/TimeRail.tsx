import { amount, codex, type AttackPage } from './codex';

/** Every rail has the same scale, so a slow familiar's rail is longer than a quick one's. */
const LONGEST = Math.max(...codex.familiars.map((f) => f.attack.cycle));

function TimeRail({ attack, noun }: { attack: AttackPage; noun: string }): JSX.Element {
  const width = (seconds: number): string => `${(seconds / LONGEST) * 100}%`;
  const half = Array.from({ length: Math.floor(LONGEST * 2) + 1 }, (_, i) => i / 2);
  const starts = attack.steps.map((_, i) =>
    attack.steps.slice(0, i).reduce((sum, s) => sum + s.windup + s.strike + s.recovery, 0)
  );
  return (
    <figure className="cx-rail">
      <div className="cx-rail-track" aria-hidden="true">
        {attack.steps.map((s, i) => (
          <span key={i} className="cx-rail-hit" style={{ left: width(starts[i]! + s.windup + s.strike / 2) }}>
            {amount(s.damage)}
          </span>
        ))}
        <div className="cx-rail-bar" style={{ width: width(attack.cycle) }}>
          {attack.steps.map((s, i) => (
            <span key={i} className="cx-rail-step" style={{ flexGrow: s.windup + s.strike + s.recovery }}>
              <i data-part="windup" style={{ flexGrow: s.windup }} />
              <i data-part="strike" style={{ flexGrow: s.strike }} />
              <i data-part="recovery" style={{ flexGrow: s.recovery }} />
            </span>
          ))}
        </div>
        {half.map((t) => (
          <span key={t} className="cx-rail-time" style={{ left: width(t) }}>
            {t}
          </span>
        ))}
      </div>
      <figcaption>
        <span className="cx-rail-key" aria-hidden="true">
          <span>
            <i data-part="windup" /> wind-up
          </span>
          <span>
            <i data-part="strike" /> strike
          </span>
          <span>
            <i data-part="recovery" /> recovery, in seconds
          </span>
        </span>
        <ol className="cx-unseen">
          {attack.steps.map((s, i) => (
            <li key={i}>
              {noun} {i + 1}: {amount(s.windup, 's')} wind-up, {amount(s.strike, 's')} strike for {amount(s.damage)}{' '}
              damage, {amount(s.recovery, 's')} recovery.
            </li>
          ))}
        </ol>
      </figcaption>
    </figure>
  );
}

export default TimeRail;
