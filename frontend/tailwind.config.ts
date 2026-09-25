import type { Config } from "tailwindcss";

const withAlpha = (v: string) => `rgb(var(${v}) / <alpha-value>)`;

const config: Config = {
  darkMode: "class",
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: withAlpha("--color-ink"),
        paper: withAlpha("--color-paper"),
        primary: withAlpha("--color-primary"),
        primaryDark: withAlpha("--color-primaryDark"),
        clinical: withAlpha("--color-clinical"),
        accent: withAlpha("--color-accent"),
        muted: withAlpha("--color-muted"),
        line: withAlpha("--color-line"),
        success: withAlpha("--color-success"),
        warning: withAlpha("--color-warning"),
        danger: withAlpha("--color-danger"),
        surface: withAlpha("--color-surface"),
        brandDark: withAlpha("--color-brandDark"),
        brandDarkLine: "rgba(255,255,255,0.08)",
      },
      fontFamily: {
        // `serif` is kept as an alias for the display face so existing
        // font-serif headings pick it up.
        display: ["var(--font-display)", "ui-sans-serif", "system-ui", "sans-serif"],
        serif: ["var(--font-display)", "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(20,32,30,0.04)",
        panel: "0 18px 48px -16px rgba(20,32,30,0.22)",
      },
    },
  },
  plugins: [],
};
export default config;
