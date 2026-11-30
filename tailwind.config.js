/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--cf-canvas) / <alpha-value>)',
        surface: 'rgb(var(--cf-surface) / <alpha-value>)',
        raised: 'rgb(var(--cf-raised) / <alpha-value>)',
        ink: 'rgb(var(--cf-ink) / <alpha-value>)',
        'ink-2': 'rgb(var(--cf-ink-2) / <alpha-value>)',
        'ink-3': 'rgb(var(--cf-ink-3) / <alpha-value>)',
        accent: 'rgb(var(--cf-accent) / <alpha-value>)',
        'accent-hover': 'rgb(var(--cf-accent-hover) / <alpha-value>)',
        'accent-text': 'rgb(var(--cf-accent-text) / <alpha-value>)',
        'accent-soft': 'rgb(var(--cf-accent-soft) / <alpha-value>)',
        success: 'rgb(var(--cf-success) / <alpha-value>)',
        'success-text': 'rgb(var(--cf-success-text) / <alpha-value>)',
        'success-soft': 'rgb(var(--cf-success-soft) / <alpha-value>)',
        warn: 'rgb(var(--cf-warn) / <alpha-value>)',
        'warn-text': 'rgb(var(--cf-warn-text) / <alpha-value>)',
        'warn-soft': 'rgb(var(--cf-warn-soft) / <alpha-value>)',
        danger: 'rgb(var(--cf-danger) / <alpha-value>)',
        'danger-text': 'rgb(var(--cf-danger-text) / <alpha-value>)',
        'danger-soft': 'rgb(var(--cf-danger-soft) / <alpha-value>)',
        scrim: 'rgb(var(--cf-scrim) / <alpha-value>)',
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
