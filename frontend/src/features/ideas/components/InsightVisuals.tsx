import React, { useState } from "react";
import type { InsightVisual, LandscapeItem } from "features/core/apollo/operationTypes";
import { External, Favicon, asSentence } from "features/ideas/components/SimilarSources";

/** "MealBoard - Meal Planner" → "MealBoard"; "owner/repo" → "repo". */
export const shortName = (item: LandscapeItem) =>
  (item.source === "GitHub" ? item.title.split("/").pop() ?? item.title : item.title).split(/\s[–—-]\s|:\s/)[0].trim();

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** "2025-03" → "Mar 2025". */
const monthLabel = (value: string) => {
  const [year, month] = value.split("-").map(Number);
  return month ? new Date(year, month - 1).toLocaleDateString("en", { month: "short", year: "numeric" }) : value;
};

const Comparison: React.FC<{ visual: InsightVisual; items: LandscapeItem[] }> = ({ visual, items }) => (
  <table className="manifest-visual-table">
    <thead>
      <tr>
        <th scope="col"><span className="sr-only">Product</span></th>
        {visual.columns.map((column) => <th key={column} scope="col">{column}</th>)}
      </tr>
    </thead>
    <tbody>
      {visual.rows.map((row) => {
        const item = items[row.source - 1];
        return item ? (
          <tr key={row.source}>
            <th scope="row">
              <External url={item.url}>{shortName(item)}</External>
            </th>
            {row.cells.map((cell, index) => <td key={visual.columns[index] ?? index}>{cell}</td>)}
          </tr>
        ) : null;
      })}
    </tbody>
  </table>
);

const W = 320;
const H = 84;

/** One line from a zero baseline. Pointing at it reads out that month. */
const Trend: React.FC<{ visual: InsightVisual }> = ({ visual }) => {
  const { points } = visual;
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(...points.map((point) => point.y)) || 1;
  const x = (index: number) => (index / (points.length - 1)) * W;
  const y = (value: number) => H - (value / top) * (H - 6);
  // A column with a rounded top, standing on the baseline.
  const step = W / points.length;
  const column = (index: number, to: number) => {
    const [from, end, r] = [index * step + 1, (index + 1) * step - 1, Math.min(4, H - to)];
    return `M${from},${H}V${to + r}Q${from},${to} ${from + r},${to}H${end - r}Q${end},${to} ${end},${to + r}V${H}Z`;
  };
  const shown = points[at ?? points.length - 1];
  return (
    <div className="manifest-visual-trend">
      <p className="manifest-visual-readout" aria-hidden="true">
        <strong>{compact.format(shown.y)}</strong> {visual.columns[0] || "readers"} in {monthLabel(shown.label)}
      </p>
      <svg
        viewBox={`-5 -4 ${W + 10} ${H + 6}`}
        role="img"
        aria-label={`${visual.takeaway}. From ${compact.format(points[0].y)} in ${monthLabel(points[0].label)} to ${compact.format(points[points.length - 1].y)} in ${monthLabel(points[points.length - 1].label)}.`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const along = (event.clientX - box.left) / box.width;
          const index = visual.kind === "columns" ? Math.floor(along * points.length) : Math.round(along * (points.length - 1));
          setAt(Math.min(points.length - 1, Math.max(0, index)));
        }}
        onPointerLeave={() => setAt(null)}
      >
        <line className="manifest-visual-axis" x1={0} x2={W} y1={H} y2={H} />
        {visual.kind === "columns" ? points.map((point, i) => (
          <path className="manifest-visual-column" data-lit={i === (at ?? points.length - 1) || undefined} d={column(i, y(point.y))} key={point.label} />
        )) : (
          <>
            {at !== null ? <line className="manifest-visual-axis" x1={x(at)} x2={x(at)} y1={0} y2={H} /> : null}
            <polyline className="manifest-visual-line" points={points.map((point, i) => `${x(i)},${y(point.y)}`).join(" ")} />
            <circle className="manifest-visual-dot" cx={x(at ?? points.length - 1)} cy={y(shown.y)} r={4} />
          </>
        )}
      </svg>
      <p className="manifest-visual-ends" aria-hidden="true">
        <span>{monthLabel(points[0].label)}</span>
        <span>{monthLabel(points[points.length - 1].label)}</span>
      </p>
    </div>
  );
};

/** 3900000 with "$" → "$3.9M"; 50 with "%" → "50%". */
const amount = (value: number, unit = "") =>
  unit === "$" ? `$${compact.format(value)}` : unit === "%" ? `${value}%` : compact.format(value);

/** One measure, longest first: the name and its number above each bar. */
const Bars: React.FC<{ visual: InsightVisual; items: LandscapeItem[] }> = ({ visual, items }) => {
  const [unit] = visual.columns;
  const top = unit === "%" ? 100 : Math.max(...visual.points.map((point) => point.y)) || 1;
  return (
    <ul className="manifest-visual-bars">
      {visual.points.map((point) => (
        <li key={point.label}>
          <External url={items[(point.source ?? 0) - 1]?.url ?? null}>{point.label}</External>
          <span>{amount(point.y, unit)}</span>
          <div aria-hidden="true"><i style={{ width: `${(point.y / top) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
};

const RING = 2 * Math.PI * 40;

/** Who the money comes from: the note's own customers in full ink, everyone else fading behind. */
const Donut: React.FC<{ visual: InsightVisual }> = ({ visual }) => {
  const [unit, whole] = visual.columns;
  const total = visual.points.reduce((sum, point) => sum + point.y, 0) || 1;
  const marked = visual.points.some((point) => point.x === 1);
  const ordered = [...visual.points].sort((a, b) => b.x - a.x || b.y - a.y);
  let before = 0;
  let faded = marked ? 1 : 0;
  const slices = ordered.map((point) => {
    const start = before;
    before += point.y / total;
    return { point, start, share: point.y / total, ink: point.x === 1 ? 1 : 0.62 * 0.68 ** faded++ + (marked ? 0 : 0.3) };
  });
  return (
    <>
      <div className="manifest-visual-donut">
        <svg aria-hidden="true" viewBox="0 0 100 100">
          {slices.map(({ point, start, share, ink }) => (
            <circle cx="50" cy="50" fill="none" key={point.label} opacity={ink} r="40" stroke="currentColor"
              strokeDasharray={`${Math.max(share * RING - 1.2, 0.4)} ${RING}`} strokeDashoffset={-start * RING} strokeWidth="15" transform="rotate(-90 50 50)" />
          ))}
          <text dominantBaseline="central" fill="currentColor" textAnchor="middle" x="50" y="50">{whole ?? amount(total, unit)}</text>
        </svg>
        <ul>
          {slices.map(({ point, share, ink }) => (
            <li data-marked={point.x === 1 || undefined} key={point.label}>
              <i aria-hidden="true" style={{ opacity: ink }} />
              <span>{point.label}</span>
              <span>{amount(point.y, unit)} · {Math.round(share * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>
      {visual.rows.length ? (
        <dl className="manifest-visual-sizes">
          {visual.rows.map((row) => <div key={row.cells[0]}><dt>{row.cells[0]}</dt><dd>{row.cells[1]}</dd></div>)}
        </dl>
      ) : null}
    </>
  );
};

/** A few headline numbers, each with what it counts. */
const Stats: React.FC<{ visual: InsightVisual }> = ({ visual }) => (
  <dl className="manifest-visual-stats">
    {visual.points.map((point, index) => (
      <div key={point.label}><dt>{point.label}</dt><dd>{amount(point.y, visual.columns[index])}</dd></div>
    ))}
  </dl>
);

const Quotes: React.FC<{ visual: InsightVisual; items: LandscapeItem[] }> = ({ visual, items }) => (
  <ul className="manifest-visual-quotes">
    {visual.rows.map((row) => {
      const item = items[row.source - 1];
      return item ? (
        <li key={row.source}>
          <blockquote>“{row.cells[0]}”</blockquote>
          <External className="manifest-visual-by" url={item.url}>
            {[item.metric === "comment" ? item.source : item.metric, item.year].filter(Boolean).join(" · ")}
          </External>
        </li>
      ) : null;
    })}
  </ul>
);

/** Low, middle and high on two axes: a judgement, so it is drawn coarse. */
const Positioning: React.FC<{ visual: InsightVisual }> = ({ visual }) => {
  const [left, right, bottom, top] = visual.columns;
  return (
    <div className="manifest-visual-map">
      <span className="manifest-visual-ends"><span>{top}</span></span>
      <div className="manifest-visual-cells">
        {[1, 0.5, 0].flatMap((y) =>
          [0, 0.5, 1].map((x) => (
            <div key={`${x}-${y}`}>
              {visual.points.filter((p) => p.x === x && p.y === y).map((p) => <span key={p.label}>{p.label}</span>)}
            </div>
          )),
        )}
      </div>
      <span className="manifest-visual-ends"><span>{bottom} · {left}</span><span>{right}</span></span>
    </div>
  );
};

/** One picture of the evidence: its point first, then the marks, then what they can't tell you. */
const InsightFigure: React.FC<{ visual: InsightVisual; items: LandscapeItem[] }> = ({ visual, items }) => {
  const body =
    visual.kind === "comparison" ? <Comparison items={items} visual={visual} />
    : visual.kind === "bars" ? <Bars items={items} visual={visual} />
    : visual.kind === "donut" ? <Donut visual={visual} />
    : visual.kind === "stats" ? <Stats visual={visual} />
    : (visual.kind === "trend" || visual.kind === "columns") && visual.points.length > 1 ? <Trend visual={visual} />
    : visual.kind === "quotes" ? <Quotes items={items} visual={visual} />
    : visual.kind === "positioning" ? <Positioning visual={visual} />
    : null;
  return body ? (
    <figure className="manifest-visual" data-kind={visual.kind}>
      <figcaption>{asSentence(visual.takeaway)}</figcaption>
      {body}
      {visual.note ? <p className="manifest-visual-note">{visual.note}</p> : null}
    </figure>
  ) : null;
};

/** A product's own icon, or its site's. */
export const ProductIcon: React.FC<{ item: LandscapeItem }> = ({ item }) => {
  const [failed, setFailed] = useState(false);
  return item.image && !failed ? (
    <img alt="" className="manifest-insight-icon" loading="lazy" onError={() => setFailed(true)} src={item.image} />
  ) : (
    <span className="manifest-insight-icon"><Favicon item={item} /></span>
  );
};

export default InsightFigure;
