/** @type {import('tailwindcss').Config} */
function withAlpha(cssVar) {
  return ({ opacityValue }) => {
    if (opacityValue === undefined || opacityValue === '1') {
      return `var(${cssVar})`;
    }
    const num = Number(opacityValue);
    const pct = Number.isFinite(num)
      ? `${Math.round(num * 10000) / 100}%`
      : `calc(${opacityValue} * 100%)`;
    return `color-mix(in srgb, var(${cssVar}) ${pct}, transparent)`;
  };
}

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Text"',
          '"SF Pro SC"',
          '"PingFang SC"',
          '"Segoe UI Variable"',
          '"Segoe UI Variable Text"',
          '"Microsoft YaHei UI"',
          '"Segoe UI"',
          'system-ui',
          'sans-serif',
        ],
        mono: [
          '"SF Mono"',
          '"JetBrains Mono"',
          '"Cascadia Code"',
          'Consolas',
          '"Courier New"',
          'monospace',
        ],
      },
      colors: {
        apple: {
          bg: withAlpha('--bg-surface'),
          chrome: withAlpha('--bg-chrome'),
          menubar: withAlpha('--bg-menubar'),
          toolbar: withAlpha('--bg-toolbar'),
          toolbarHover: withAlpha('--bg-toolbar-hover'),
          surface: withAlpha('--bg-surface'),
          panel: withAlpha('--bg-panel'),
          elevated: withAlpha('--bg-elevated'),
          sidebar: withAlpha('--bg-sidebar'),
          statusbar: withAlpha('--bg-statusbar'),
          tabInactive: withAlpha('--bg-tab-inactive'),
          tabActive: withAlpha('--bg-tab-active'),
          gridHeader: withAlpha('--bg-grid-header'),
          gridStripe: withAlpha('--bg-grid-stripe'),
          gridHover: withAlpha('--bg-grid-hover'),
          selected: withAlpha('--bg-selected'),
          card: withAlpha('--bg-card'),
          control: withAlpha('--bg-control'),
          hover: withAlpha('--bg-hover'),
          active: withAlpha('--bg-active'),
          separator: withAlpha('--separator'),
          separatorStrong: withAlpha('--separator-strong'),
          borderLight: withAlpha('--border-light'),
          text: withAlpha('--text-primary'),
          secondary: withAlpha('--text-secondary'),
          tertiary: withAlpha('--text-tertiary'),
          accent: withAlpha('--accent'),
          accentHover: withAlpha('--accent-hover'),
          accentSoft: withAlpha('--accent-soft'),
          green: withAlpha('--sys-green'),
          red: withAlpha('--sys-red'),
          orange: withAlpha('--sys-orange'),
          yellow: withAlpha('--sys-yellow'),
          blue: withAlpha('--sys-blue'),
          purple: withAlpha('--sys-purple'),
          pink: withAlpha('--sys-pink'),
          teal: withAlpha('--sys-teal'),
        },
      },
      borderRadius: {
        apple: '8px',
        appleLg: '12px',
        appleSm: '6px',
      },
      boxShadow: {
        'apple-sm': 'var(--shadow-sm)',
        'apple-md': 'var(--shadow-md)',
        'apple-lg': 'var(--shadow-lg)',
        'apple-sheet': 'var(--shadow-sheet)',
        'tg-tab': 'var(--shadow-tab)',
      },
      transitionTimingFunction: {
        apple: 'cubic-bezier(0.22, 1, 0.36, 1)',
        'apple-spring': 'cubic-bezier(0.32, 0.72, 0, 1)',
      },
    },
  },
  plugins: [],
};
