/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
                                                                             
                                                                           
                                                                            
                                                                           
                                                                              
    fontWeight: {
      thin: '400',
      extralight: '400',
      light: '400',
      normal: '400',
      medium: '550',
      semibold: '550',
      bold: '550',
      extrabold: '550',
      black: '550',
    },
    extend: {
      colors: {
                                                                              
                                                                                 
        bg: {
          base: 'rgb(var(--bg-base-rgb) / <alpha-value>)',
          panel: 'rgb(var(--bg-panel-rgb) / <alpha-value>)',
          elevated: 'rgb(var(--bg-elevated-rgb) / <alpha-value>)',
          overlay: 'rgb(var(--bg-overlay-rgb) / <alpha-value>)',
          input: 'rgb(var(--bg-input-rgb) / <alpha-value>)',
          hover: 'rgb(var(--bg-hover-rgb) / <alpha-value>)',
        },
        border: {
          subtle: 'rgb(var(--border-subtle-rgb) / <alpha-value>)',
          DEFAULT: 'rgb(var(--border-rgb) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          hover: 'rgb(var(--accent-hover-rgb) / <alpha-value>)',
          strong: 'rgb(var(--accent-strong-rgb) / <alpha-value>)',
          soft: 'var(--accent-soft, rgba(204,120,92,0.12))',
                                                                               
                                                       
          foreground: 'rgb(var(--accent-foreground-rgb) / <alpha-value>)',
        },
        info: 'rgb(var(--info-rgb) / <alpha-value>)',
        success: 'rgb(var(--success-rgb) / <alpha-value>)',
        warn: 'rgb(var(--warn-rgb) / <alpha-value>)',
        danger: 'rgb(var(--danger-rgb) / <alpha-value>)',
        text: {
          primary: 'rgb(var(--text-primary-rgb) / <alpha-value>)',
          secondary: 'rgb(var(--text-secondary-rgb) / <alpha-value>)',
          tertiary: 'rgb(var(--text-tertiary-rgb) / <alpha-value>)',
          muted: 'rgb(var(--text-muted-rgb) / <alpha-value>)',
        },
                                                                              
                                                                               
        ink: {
          void: 'rgb(var(--ink-void-rgb) / <alpha-value>)',
          900: 'rgb(var(--ink-900-rgb) / <alpha-value>)',
          800: 'rgb(var(--ink-800-rgb) / <alpha-value>)',
          700: 'rgb(var(--ink-700-rgb) / <alpha-value>)',
          600: 'rgb(var(--ink-600-rgb) / <alpha-value>)',
          500: 'rgb(var(--ink-500-rgb) / <alpha-value>)',
        },
        ember: {
          DEFAULT: 'rgb(var(--ember-rgb) / <alpha-value>)',
          hot: 'rgb(var(--ember-hot-rgb) / <alpha-value>)',
          deep: 'rgb(var(--ember-deep-rgb) / <alpha-value>)',
        },
        sig: {
          live: 'rgb(var(--sig-live-rgb) / <alpha-value>)',
          warn: 'rgb(var(--sig-warn-rgb) / <alpha-value>)',
          stop: 'rgb(var(--sig-stop-rgb) / <alpha-value>)',
          cool: 'rgb(var(--sig-cool-rgb) / <alpha-value>)',
        },
                                                                                  
                                                                                   
        tabgroup: {
          1: 'rgb(var(--tabgroup-1-rgb) / <alpha-value>)',
          2: 'rgb(var(--tabgroup-2-rgb) / <alpha-value>)',
          3: 'rgb(var(--tabgroup-3-rgb) / <alpha-value>)',
          4: 'rgb(var(--tabgroup-4-rgb) / <alpha-value>)',
          5: 'rgb(var(--tabgroup-5-rgb) / <alpha-value>)',
          6: 'rgb(var(--tabgroup-6-rgb) / <alpha-value>)',
          7: 'rgb(var(--tabgroup-7-rgb) / <alpha-value>)',
          8: 'rgb(var(--tabgroup-8-rgb) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['"Inter"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'Cascadia Mono', 'Consolas', 'monospace'],
        serif: ['ui-serif', 'Iowan Old Style', 'Palatino Linotype', 'Georgia', 'serif'],
      },
      fontSize: {
        '2xs': ['11px', { lineHeight: '1.4' }],
                                                                                
                                                                                
                                                                 
        micro: ['var(--type-micro, 10px)', { lineHeight: '1.2', letterSpacing: '0.1em', fontWeight: '550' }],
        display: ['var(--type-display, 22px)', { lineHeight: '1.36', letterSpacing: '-0.005em', fontWeight: '400' }],
        title: ['var(--type-title, 17px)', { lineHeight: '1.3', letterSpacing: '-0.01em', fontWeight: '550' }],
        body: ['var(--type-body, 14px)', { lineHeight: '1.6' }],
        label: ['var(--type-label, 12px)', { lineHeight: '1.4', fontWeight: '400' }],
        caption: ['var(--type-caption, 11px)', { lineHeight: '1.4' }],
        figure: ['var(--type-figure, 28px)', { lineHeight: '1.07', letterSpacing: '-0.02em', fontWeight: '400' }],
      },
      borderRadius: {
                                                                                
                                                                        
                                                                           
                            
        xs: 'var(--radius-xs, 6px)',
        sm: 'var(--radius-sm, 8px)',
        md: 'var(--radius-md, 10px)',
        lg: 'var(--radius-lg, 12px)',
        xl: 'var(--radius-xl, 14px)',
        '2xl': 'var(--radius-2xl, 18px)',
        pane: 'var(--radius-pane, 14px)',
      },
      boxShadow: {
        e1: 'var(--shadow-e1)',
        e2: 'var(--shadow-e2)',
        e3: 'var(--shadow-e3)',
        e4: 'var(--shadow-e4)',
        pane: 'var(--shadow-pane)',
        accent: 'var(--shadow-accent)',
      },
      animation: {
        'fade-in': 'fadeIn var(--dur, 0.16s) var(--ease-out, ease-out)',
        'fade-out': 'fadeOut var(--dur, 0.16s) var(--ease-out, ease-out) forwards',
        'slide-up': 'slideUp var(--dur-base, 0.24s) var(--ease-out, ease-out)',
        'scale-in': 'scaleIn var(--dur, 0.16s) var(--ease-out, ease-out)',
        'scale-out': 'scaleOut var(--dur, 0.16s) var(--ease-out, ease-out) forwards',
        'pulse-soft': 'pulseSoft 2s ease-in-out infinite',
      },
      keyframes: {
        fadeIn: { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        fadeOut: { '0%': { opacity: '1' }, '100%': { opacity: '0' } },
        slideUp: { '0%': { opacity: '0', transform: 'translateY(6px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        scaleIn: { '0%': { opacity: '0', transform: 'scale(0.97)' }, '100%': { opacity: '1', transform: 'scale(1)' } },
        scaleOut: { '0%': { opacity: '1', transform: 'scale(1)' }, '100%': { opacity: '0', transform: 'scale(0.97)' } },
        pulseSoft: { '0%, 100%': { opacity: '0.5' }, '50%': { opacity: '1' } },
      },
    },
  },
  plugins: [],
};
