import type { Diagram, Mark } from './codex';
import { amount } from './codex';

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const WIDTH = 440;
const MAX_HEIGHT = 300;

/** Where a point `ahead` metres along `dir` and `side` metres to its right lands on the page. */
const along = (dir: number, ahead: number, side: number): [number, number] => [
  Math.sin(dir) * ahead + Math.cos(dir) * side,
  -(Math.cos(dir) * ahead - Math.sin(dir) * side),
];

function laneCorners(m: Extract<Mark, { t: 'lane' }>): [number, number][] {
  const corner = (ahead: number, side: number): [number, number] => {
    const [x, y] = along(m.dir, ahead, side);
    return [m.x + x, y - m.z];
  };
  return [corner(0, -m.from / 2), corner(m.length, -m.to / 2), corner(m.length, m.to / 2), corner(0, m.from / 2)];
}

function reach(m: Mark): [number, number][] {
  switch (m.t) {
    case 'disc':
    case 'dot':
      return [
        [m.x - m.r, -m.z - m.r],
        [m.x + m.r, -m.z + m.r],
      ];
    case 'ring':
      return [
        [m.x - m.outer, -m.z - m.outer],
        [m.x + m.outer, -m.z + m.outer],
      ];
    case 'sector':
      return [-1, -0.5, 0, 0.5, 1].map((k) => along(m.dir + m.half * k, m.r, 0)).concat([[0, 0]]);
    case 'lane':
      return laneCorners(m);
    case 'path':
      return m.points.map(([x, z]) => [x, -z]);
    case 'measure':
      return [
        [m.from[0], -m.from[1]],
        [m.to[0], -m.to[1]],
      ];
  }
}

/** Whole squares around everything, and never a cramped little drawing. */
function frame(marks: readonly Mark[]): Box {
  const points = marks.flatMap(reach);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const box = {
    x0: Math.floor(Math.min(...xs) - 0.6),
    x1: Math.ceil(Math.max(...xs) + 0.6),
    y0: Math.floor(Math.min(...ys) - 0.6),
    y1: Math.ceil(Math.max(...ys) + 0.6),
  };
  while (box.y1 - box.y0 < 5) {
    box.y0 -= 1;
    if (box.y1 - box.y0 < 5) box.y1 += 1;
  }
  // Paper to both sides until the drawing is as wide as the column and not too tall for it.
  while (((box.y1 - box.y0) * WIDTH) / (box.x1 - box.x0) > MAX_HEIGHT || box.x1 - box.x0 < 10) {
    box.x0 -= 1;
    box.x1 += 1;
  }
  return box;
}

const joined = (points: readonly (readonly [number, number])[], s: number): string =>
  points.map(([x, y]) => `${(x * s).toFixed(1)},${(y * s).toFixed(1)}`).join(' ');

function Arrow({ points, s }: { points: readonly (readonly [number, number])[]; s: number }): JSX.Element {
  const [ax, ay] = points[points.length - 2]!;
  const [bx, by] = points[points.length - 1]!;
  const angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
  return (
    <path
      className="cx-plan-head"
      d="M-9 -5.5 0 0 -9 5.5"
      transform={`translate(${(bx * s).toFixed(1)} ${(by * s).toFixed(1)}) rotate(${angle.toFixed(1)})`}
    />
  );
}

function Shape({ mark: m, s }: { mark: Mark; s: number }): JSX.Element | null {
  switch (m.t) {
    case 'disc':
      return <circle data-tone={m.tone} data-dashed={m.dashed} cx={m.x * s} cy={-m.z * s} r={m.r * s} />;
    case 'ring': {
      const circle = (r: number): string =>
        `M${(m.x - r) * s} ${-m.z * s}a${r * s} ${r * s} 0 1 0 ${2 * r * s} 0a${r * s} ${r * s} 0 1 0 ${-2 * r * s} 0z`;
      return <path data-tone={m.tone} fillRule="evenodd" d={circle(m.outer) + circle(m.inner)} />;
    }
    case 'sector': {
      const [ax, ay] = along(m.dir - m.half, m.r, 0);
      const [bx, by] = along(m.dir + m.half, m.r, 0);
      const wide = m.half * 2 > Math.PI ? 1 : 0;
      return (
        <path
          data-tone={m.tone}
          d={`M0 0L${ax * s} ${ay * s}A${m.r * s} ${m.r * s} 0 ${wide} 1 ${bx * s} ${by * s}z`}
        />
      );
    }
    case 'lane':
      return <polygon data-tone={m.tone} points={joined(laneCorners(m), s)} />;
    case 'path': {
      const points = m.points.map(([x, z]) => [x, -z] as const);
      return (
        <g>
          <polyline className="cx-plan-path" points={joined(points, s)} />
          {m.arrow && <Arrow points={points} s={s} />}
        </g>
      );
    }
    case 'dot':
      return <circle className="cx-plan-dot" data-who={m.who} cx={m.x * s} cy={-m.z * s} r={m.r * s} />;
    case 'measure':
      return null;
  }
}

function Measure({ mark: m, s }: { mark: Extract<Mark, { t: 'measure' }>; s: number }): JSX.Element {
  const [x1, y1, x2, y2] = [m.from[0] * s, -m.from[1] * s, m.to[0] * s, -m.to[1] * s];
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = (-(y2 - y1) / length) * 5;
  const ny = ((x2 - x1) / length) * 5;
  const text = amount(m.value, 'm');
  const upright = Math.abs(x2 - x1) < 1;
  return (
    <g className="cx-plan-measure">
      <path
        d={`M${x1} ${y1}L${x2} ${y2}M${x1 - nx} ${y1 - ny}l${2 * nx} ${2 * ny}M${x2 - nx} ${y2 - ny}l${2 * nx} ${2 * ny}`}
      />
      <text
        x={(x1 + x2) / 2 - (upright ? 9 : 0)}
        y={(y1 + y2) / 2 + (upright ? 6 : -8)}
        textAnchor={upright ? 'end' : 'middle'}
      >
        {text}
      </text>
    </g>
  );
}

/** One square is one metre. The one acting faces up the page. */
function GroundPlan({ diagram }: { diagram: Diagram }): JSX.Element {
  const box = frame(diagram.marks);
  const across = box.x1 - box.x0;
  const deep = box.y1 - box.y0;
  const s = WIDTH / across;
  const lines: string[] = [];
  for (let x = box.x0; x <= box.x1; x++) lines.push(`M${x * s} ${box.y0 * s}V${box.y1 * s}`);
  for (let y = box.y0; y <= box.y1; y++) lines.push(`M${box.x0 * s} ${y * s}H${box.x1 * s}`);
  return (
    <figure className="cx-plan">
      <svg
        viewBox={`${box.x0 * s - 1} ${box.y0 * s - 1} ${across * s + 2} ${deep * s + 2}`}
        width={across * s + 2}
        height={deep * s + 2}
        aria-hidden="true"
      >
        <path className="cx-plan-grid" d={lines.join('')} />
        {diagram.marks.map((m, i) => (
          <Shape key={i} mark={m} s={s} />
        ))}
        {diagram.marks.map((m, i) => (m.t === 'measure' ? <Measure key={i} mark={m} s={s} /> : null))}
      </svg>
      <figcaption>{diagram.text}</figcaption>
    </figure>
  );
}

export default GroundPlan;
