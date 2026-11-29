export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <span className="inline-grid place-items-center rounded-[8px] bg-[#134e4a] shrink-0" style={{ width: size, height: size }}>
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M12 5.2c-1.4 0-2-.7-3.2-.7-1.6 0-3.3 1.2-3.3 3.9 0 1.6.5 3 .9 4.6.5 2.2.8 6.5 2.4 6.5 1.2 0 1.2-1.6 1.6-3.3.3-1.1.6-1.9 1.6-1.9s1.3.8 1.6 1.9c.4 1.7.4 3.3 1.6 3.3 1.6 0 1.9-4.3 2.4-6.5.4-1.6.9-3 .9-4.6 0-2.7-1.7-3.9-3.3-3.9-1.2 0-1.8.7-3.2.7Z" fill="#fff"/>
      </svg>
    </span>
  );
}
