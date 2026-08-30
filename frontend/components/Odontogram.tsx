"use client";

// Adult FDI notation, arranged in the classic dental-chart horseshoe layout.
const UPPER_RIGHT = [18, 17, 16, 15, 14, 13, 12, 11];
const UPPER_LEFT = [21, 22, 23, 24, 25, 26, 27, 28];
const LOWER_LEFT = [38, 37, 36, 35, 34, 33, 32, 31];
const LOWER_RIGHT = [41, 42, 43, 44, 45, 46, 47, 48];

const CONDITION_COLORS: Record<string, string> = {
  healthy: "#FFFFFF",
  caries: "#E1404A",
  filled: "#4F5DED",
  crown: "#E3A008",
  implant: "#1AAE6F",
  bridge: "#8A94A6",
  root_canal: "#C97B4A",
  extracted: "#12181B",
  missing: "#E7E9EF",
};

function Tooth({
  number,
  condition,
  onClick,
}: {
  number: number;
  condition?: string;
  onClick: (n: number) => void;
}) {
  const fill = condition ? CONDITION_COLORS[condition] || "#FFFFFF" : "#FFFFFF";
  return (
    <button
      onClick={() => onClick(number)}
      className="flex flex-col items-center gap-1 group"
      title={`Tooth ${number}${condition ? ` — ${condition.replace("_", " ")}` : ""}`}
    >
      <svg width="28" height="32" viewBox="0 0 28 32">
        <path
          d="M14 2 C20 2 24 6 24 12 C24 18 21 28 17 30 C15.5 31 14.5 29 14 26 C13.5 29 12.5 31 11 30 C7 28 4 18 4 12 C4 6 8 2 14 2 Z"
          fill={fill}
          stroke="#8A94A6"
          strokeWidth="1"
          className="group-hover:stroke-primary transition-colors"
        />
      </svg>
      <span className="text-[10px] text-muted">{number}</span>
    </button>
  );
}

export default function Odontogram({
  chartEntries,
  onToothClick,
}: {
  chartEntries: any[];
  onToothClick: (toothNumber: number) => void;
}) {
  const conditionByTooth: Record<number, string> = {};
  for (const entry of chartEntries) {
    conditionByTooth[entry.tooth_number] = entry.condition;
  }

  return (
    <div className="border border-line rounded-xl bg-surface shadow-card p-4 sm:p-6">
      <h3 className="text-base font-serif text-ink mb-4 text-center">Odontogram</h3>
      {/* The full arch is wider than a phone screen — allow horizontal scroll so
          no teeth get clipped, and center it when it does fit. */}
      <div className="overflow-x-auto">
        <div className="flex flex-col items-center gap-1 w-max mx-auto px-1">
          <div className="flex gap-1">
            {UPPER_RIGHT.map((n) => (
              <Tooth key={n} number={n} condition={conditionByTooth[n]} onClick={onToothClick} />
            ))}
            <div className="w-3" />
            {UPPER_LEFT.map((n) => (
              <Tooth key={n} number={n} condition={conditionByTooth[n]} onClick={onToothClick} />
            ))}
          </div>
          <div className="w-full border-t border-line my-2" />
          <div className="flex gap-1">
            {LOWER_LEFT.map((n) => (
              <Tooth key={n} number={n} condition={conditionByTooth[n]} onClick={onToothClick} />
            ))}
            <div className="w-3" />
            {LOWER_RIGHT.map((n) => (
              <Tooth key={n} number={n} condition={conditionByTooth[n]} onClick={onToothClick} />
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 mt-6 justify-center">
        {Object.entries(CONDITION_COLORS)
          .filter(([k]) => k !== "healthy")
          .map(([condition, color]) => (
            <div key={condition} className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full border border-line" style={{ backgroundColor: color }} />
              <span className="text-xs text-muted capitalize">{condition.replace("_", " ")}</span>
            </div>
          ))}
      </div>
    </div>
  );
}
