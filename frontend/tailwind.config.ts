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
        serif: ["'Newsreader'", "ui-serif", "Georgia", "serif"],
        sans: ["'Inter'", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)",
        panel: "-8px 0 24px rgba(16,24,40,0.08)",
      },
    },
  },
  plugins: [],
};
export default config;
