import type { Config } from "tailwindcss";

const withAlpha = (v: string) => `rgb(var(${v}) / <alpha-value>)`;

const config: Config = {
  darkMode: "class",
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}", "./lib/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: withAlpha("--color-ink"),
        paper: withAlpha("--color-paper"),
        primary: withAlpha("--color-primary"),
        onPrimary: withAlpha("--color-onPrimary"),
        brand: withAlpha("--color-brand"),
        faint: withAlpha("--color-faint"),
        lineStrong: withAlpha("--color-lineStrong"),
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
        display: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        serif: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      borderRadius: {
        // Tighter than Tailwind's defaults — soft enough to feel friendly, not bubbly.
        md: "0.375rem",
        lg: "0.5rem",
        xl: "0.625rem",
      },
      fontSize: {
        // text-13 for dense table cells; body copy stays 14px (text-sm) for readability.
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
        "13": ["0.8125rem", { lineHeight: "1.25rem" }],
      },
      boxShadow: {
        card: "none",
        xs: "0 1px 1px rgb(0 0 0 / 0.04)",
        panel: "0 1px 2px rgb(0 0 0 / 0.04), 0 12px 32px -8px rgb(0 0 0 / 0.14)",
      },
    },
  },
  plugins: [],
};
export default config;
