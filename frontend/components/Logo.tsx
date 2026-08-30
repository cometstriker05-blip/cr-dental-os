// CR Dental Care brand mark — a tooth inside a broken ring, echoing the
// clinic's printed logo. Colors come from theme tokens so it works on light,
// dark, and the near-black sidebar.

export function LogoMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full bg-primary shrink-0 ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 32 32" fill="none">
        {/* broken ring */}
        <path
          d="M16 3.5a12.5 12.5 0 0 1 8.8 3.6M28.5 16a12.5 12.5 0 0 1-3.7 8.9M16 28.5a12.5 12.5 0 0 1-8.9-3.7M3.5 16A12.5 12.5 0 0 1 7.2 7.1"
          stroke="white"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        {/* tooth */}
        <path
          d="M16 9.5c-1.6 0-2.2.7-3.3.7-1 0-1.7-.7-2.4-.2-.9.7-.7 2.3-.4 4 .3 1.5.5 3.4 1 5 .3 1.2.7 2 1.3 2 .7 0 .8-1 1-2s.3-1.7 1-1.7.8.7 1 1.7.3 2 1 2c.6 0 1-.8 1.3-2 .5-1.6.7-3.5 1-5 .3-1.7.5-3.3-.4-4-.7-.5-1.4.2-2.4.2-1.1 0-1.7-.7-3.3-.7z"
          fill="white"
        />
      </svg>
    </span>
  );
}

export function Logo({
  size = 32,
  className = "",
  textClassName = "text-white",
  subtitle,
}: {
  size?: number;
  className?: string;
  textClassName?: string;
  subtitle?: string;
}) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <LogoMark size={size} />
      <div className="leading-tight">
        <p className={`font-serif font-semibold tracking-tight ${textClassName}`} style={{ fontSize: size * 0.56 }}>
          CR Dental Care
        </p>
        {subtitle && <p className="text-[10px] uppercase tracking-wide opacity-60">{subtitle}</p>}
      </div>
    </div>
  );
}
