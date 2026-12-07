/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./index.html",
    "./App.tsx",
    "./index.tsx",
    "./components/**/*.{ts,tsx}",
    "./services/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["IBM Plex Sans", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
        mono: ["IBM Plex Mono", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      borderRadius: {
        sm: "4px",
        DEFAULT: "4px",
        md: "6px",
        lg: "8px",
        pill: "999px",
      },
      colors: {
        base: "var(--pg-ground)",
        ground: "var(--pg-ground)",
        viewer: "var(--pg-viewer)",
        surface: "var(--pg-pane)",
        pane: "var(--pg-pane)",
        sunken: "var(--pg-sunken)",
        elevated: "var(--pg-elevated)",
        line: "var(--pg-hairline)",
        "line-strong": "var(--pg-hairline-strong)",
        signal: "var(--pg-accent)",
        accent: "var(--pg-accent)",
        "accent-hover": "var(--pg-accent-hover)",
        "accent-line": "var(--pg-accent-line)",
        "accent-tint": "var(--pg-accent-tint)",
        "pg-text": "var(--pg-text)",
        "pg-text-2": "var(--pg-text-2)",
        "pg-text-3": "var(--pg-text-3)",
        ok: "var(--pg-ok)",
        warn: "var(--pg-warn)",
        danger: "var(--pg-danger)",
        "danger-text": "var(--pg-danger-text)",
      },
    },
  },
  plugins: [],
};
