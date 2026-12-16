/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        mi: {
          bg: "#080F1D",
          sidebar: "#0B1424",
          card: "#111C2E",
          elevated: "#16243A",
          hover: "#1C2B40",
          border: "#24364B",
          cyan: "#22D3EE",
          teal: "#06B6D4",
          emerald: "#34D399",
          amber: "#FBBF24",
          coral: "#FB7185",
          violet: "#A78BFA",
          text: "#F1F5F9",
          secondary: "#94A3B8",
          muted: "#64748B",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "sans-serif"],
        display: ["Inter", "system-ui", "-apple-system", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};
