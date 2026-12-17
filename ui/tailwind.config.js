/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // ---- HTA heritage palette (design tokens) ----
        ivory: "rgb(var(--c-ivory) / <alpha-value>)",
        parchment: "rgb(var(--c-parchment) / <alpha-value>)",
        sandstone: "rgb(var(--c-sandstone) / <alpha-value>)",
        "sandstone-deep": "rgb(var(--c-sandstone-deep) / <alpha-value>)",
        terracotta: "rgb(var(--c-terracotta) / <alpha-value>)",
        "terracotta-deep": "rgb(var(--c-terracotta-deep) / <alpha-value>)",
        maroon: "rgb(var(--c-maroon) / <alpha-value>)",
        bronze: "rgb(var(--c-bronze) / <alpha-value>)",
        gold: "rgb(var(--c-gold) / <alpha-value>)",
        forest: "rgb(var(--c-forest) / <alpha-value>)",
        "forest-soft": "rgb(var(--c-forest-soft) / <alpha-value>)",
        ink: "rgb(var(--c-ink) / <alpha-value>)",
        "ink-soft": "rgb(var(--c-ink-soft) / <alpha-value>)",
        line: "rgb(var(--c-line) / <alpha-value>)",
      },
      fontFamily: {
        display: ["Fraunces", "Georgia", "Cambria", "serif"],
        sans: [
          "Inter",
          "Segoe UI",
          "system-ui",
          "-apple-system",
          "Noto Sans Tamil",
          "Noto Sans Devanagari",
          "sans-serif",
        ],
      },
      borderRadius: {
        xl2: "1.25rem",
        xl3: "1.75rem",
      },
      boxShadow: {
        card: "0 1px 2px rgb(36 28 23 / 0.04), 0 8px 24px -12px rgb(36 28 23 / 0.18)",
        "card-hover":
          "0 2px 4px rgb(36 28 23 / 0.05), 0 18px 40px -18px rgb(36 28 23 / 0.28)",
        inset: "inset 0 1px 0 rgb(255 255 255 / 0.6)",
        lift: "0 24px 60px -28px rgb(94 31 39 / 0.35)",
      },
      maxWidth: {
        content: "82rem",
      },
      transitionTimingFunction: {
        heritage: "cubic-bezier(0.22, 0.61, 0.36, 1)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(10px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        pulseRing: {
          "0%": { transform: "scale(0.9)", opacity: "0.7" },
          "70%": { transform: "scale(1.35)", opacity: "0" },
          "100%": { opacity: "0" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-420px 0" },
          "100%": { backgroundPosition: "420px 0" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.5s cubic-bezier(0.22, 0.61, 0.36, 1) both",
        "fade-in": "fade-in 0.4s ease-out both",
        "pulse-ring": "pulseRing 2.2s ease-out infinite",
        shimmer: "shimmer 1.6s linear infinite",
      },
    },
  },
  plugins: [],
};
