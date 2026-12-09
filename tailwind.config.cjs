const defaultTheme = require('tailwindcss/defaultTheme');

module.exports = {
  content: ['./src/**/*.{astro,html,js,jsx,md,mdx,svelte,ts,tsx,vue}'],
  theme: {
    extend: {
      animation: {
        'loop-scroll': 'loop-scroll 50s linear infinite',
        'loop-scroll-fast': 'loop-scroll-fast 30s linear infinite',
        'loop-scroll-reverse': 'loop-scroll-reverse 50s linear infinite',
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "slide-left": "slide-left 1.5s ease-in-out",
      },
      keyframes: {
        'slide-left': {
          from: { clipPath: 'inset(0 1000% 0 0);'},
          to: { clipPath: 'inset(0 0 0 0);' }
        },
        'loop-scroll': {
          from: { transform: 'translateX(0)' },
          to: { transform: 'translateX(-100%)' },
        },
        'loop-scroll-fast': {
          from: { transform: 'translateX(0)' },
          to: { transform: 'translateX(-100%)' },
        },
        'loop-scroll-reverse': {
          from: { transform: 'translateX(-100%)' },
          to: { transform: 'translateX(0)' },
        },
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },  
      colors: {
        primary: 'var(--aw-color-primary)',
        'primary-ink': 'var(--aw-color-primary-ink)',
        secondary: 'var(--aw-color-secondary)',
        accent: 'var(--aw-color-accent)',
        default: 'var(--aw-color-text-default)',
        muted: 'var(--aw-color-text-muted)',
        destructive: 'var(--aw-color-destructive)',
        card: 'var(--aw-color-card-bg)',
      },
      fontFamily: {
        sans: ['var(--aw-font-sans)', ...defaultTheme.fontFamily.mono],
        serif: ['var(--aw-font-serif)', ...defaultTheme.fontFamily.mono],
        heading: ['var(--aw-font-heading)', ...defaultTheme.fontFamily.mono],
        mono: ['var(--aw-font-sans)', ...defaultTheme.fontFamily.mono],
        body: ['var(--aw-font-body)', ...defaultTheme.fontFamily.sans],
      },
      borderRadius: {
        none: '0',
        sm: '2px',
        DEFAULT: '2px',
        md: '2px',
        lg: '2px',
        xl: '2px',
        '2xl': '2px',
        '3xl': '2px',
        full: '2px',
      },
    },
  },
  plugins: [require('@tailwindcss/typography'), require("tailwindcss-animate"), require('@tailwindcss/forms'),],
  darkMode: 'class',
};