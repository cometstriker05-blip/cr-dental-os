"use client";

// Adult FDI chart as the dentist sees it, facing the patient: the patient's
// right is on the viewer's left. Upper 18→11 | 21→28, lower 48→41 | 31→38.
const UPPER = [[18, 17, 16, 15, 14, 13, 12, 11], [21, 22, 23, 24, 25, 26, 27, 28]];
const LOWER = [[48, 47, 46, 45, 44, 43, 42, 41], [31, 32, 33, 34, 35, 36, 37, 38]];

// Conventional charting colours (red decay, blue restoration, …).
export const CONDITION_COLORS: Record<string, string> = {
  caries: "#D23F4A",
  filled: "#3D63DD",
  root_canal: "#B8662F",
  crown: "#C99208",
  bridge: "#7C8794",
  implant: "#138A5E",
  extracted: "#1F2A28",
  missing: "#D5DBD9",
};
const LABEL: Record<string, string> = { root_canal: "Root canal" };

const SCALE = 1.35;

/** Molars are broad, incisors narrow — widths by position within the quadrant. */
function toothWidth(n: number) {
  const pos = n % 10;
  return pos >= 6 ? 34 : pos >= 4 ? 28 : pos === 3 ? 26 : 24;
}

function Tooth({ number, condition, upper, onClick, selected }: {
  number: number; condition?: string; upper: boolean; onClick: (n: number) => void; selected?: boolean;
}) {
  const w = toothWidth(number);
  const pos = number % 10;
  const multiRoot = pos >= 6;
  const fill = condition ? CONDITION_COLORS[condition] : undefined;
  const absent = condition === "extracted" || condition === "missing";
  // Crown on top, roots below; flipped for the upper arch so roots point up.
  const crown = `M3 4 Q3 1 ${w / 2} 1 Q${w - 3} 1 ${w - 3} 4 L${w - 2} 17 Q${w / 2} 21 2 17 Z`;
  const roots = multiRoot
    ? `M5 18 L7 36 Q8 38 10 36 L${w / 2} 22 L${w - 10} 36 Q${w - 8} 38 ${w - 7} 36 L${w - 5} 18`
    : `M7 18 L${w / 2 - 1} 37 Q${w / 2} 39 ${w / 2 + 1} 37 L${w - 7} 18`;
  const label = condition ? (LABEL[condition] || condition.replace(/_/g, " ")) : "no findings";
  return (
    <button
      type="button"
      onClick={() => onClick(number)}
      className={`group flex flex-col items-center gap-1 rounded-md px-0.5 pt-1 pb-0.5 transition-colors ${selected ? "bg-clinical/10" : "hover:bg-ink/[0.04]"}`}
      aria-label={`Tooth ${number}, ${label}`}
      title={`Tooth ${number} — ${label}`}
    >
      {!upper && <span className="font-mono text-[10px] text-muted">{number}</span>}
      <svg width={Math.round(w * SCALE)} height={Math.round(40 * SCALE)} viewBox={`0 0 ${w} 40`} className={upper ? "rotate-180" : ""} aria-hidden>
        <path d={roots} fill="rgb(var(--color-surface))" stroke="rgb(var(--color-muted) / 0.55)" strokeWidth="1" strokeLinejoin="round"
          opacity={absent ? 0.35 : 1} />
        <path d={crown} fill={fill && !absent ? fill : "rgb(var(--color-surface))"} fillOpacity={fill && !absent ? 0.85 : 1}
          stroke={fill ? fill : "rgb(var(--color-muted) / 0.7)"} strokeWidth="1.2" strokeDasharray={absent ? "3 2" : undefined}
          className="group-hover:stroke-[rgb(var(--color-clinical))]" />
        {condition === "extracted" && (
          <path d={`M5 5 L${w - 5} 16 M${w - 5} 5 L5 16`} stroke="#1F2A28" strokeWidth="1.6" strokeLinecap="round" />
        )}
      </svg>
      {upper && <span className="font-mono text-[10px] text-muted">{number}</span>}
    </button>
  );
}

export default function Odontogram({
  chartEntries,
  onToothClick,
  selectedTooth,
}: {
  chartEntries: any[];
  onToothClick: (toothNumber: number) => void;
  selectedTooth?: number | null;
}) {
  // Latest finding per tooth wins.
  const conditionByTooth: Record<number, string> = {};
  [...chartEntries]
    .sort((a, b) => (a.recorded_at < b.recorded_at ? -1 : 1))
    .forEach((e) => { conditionByTooth[e.tooth_number] = e.condition; });
  const used = new Set(Object.values(conditionByTooth));

  const arch = (quadrants: number[][], upper: boolean) => (
    <div className="flex items-end gap-3">
      {quadrants.map((q, i) => (
        <div key={i} className={`flex ${upper ? "items-end" : "items-start"} gap-0.5`}>
          {q.map((n) => (
            <Tooth key={n} number={n} upper={upper} condition={conditionByTooth[n]} onClick={onToothClick} selected={selectedTooth === n} />
          ))}
        </div>
      ))}
    </div>
  );

  return (
    <div>
      <div className="overflow-x-auto pb-1">
        <div className="w-max mx-auto">
          <div className="flex justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-muted mb-1 px-1">
            <span>Right</span><span>Upper</span><span>Left</span>
          </div>
          {arch(UPPER, true)}
          <div className="relative my-2">
            <div className="border-t border-line" />
            <div className="absolute left-1/2 -top-2 bottom-0 border-l border-line h-4" />
          </div>
          {arch(LOWER, false)}
          <div className="flex justify-center font-mono text-[10px] uppercase tracking-[0.14em] text-muted mt-1">Lower</div>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-4 justify-center">
        {Object.entries(CONDITION_COLORS).map(([c, color]) => (
          <span key={c} className={`flex items-center gap-1.5 text-xs ${used.has(c) ? "text-ink" : "text-muted"}`}>
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: color }} />
            {LABEL[c] || c.charAt(0).toUpperCase() + c.slice(1)}
          </span>
        ))}
      </div>
    </div>
  );
}
