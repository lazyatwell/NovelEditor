export type Theme = 'oriental' | 'light' | 'dark';
export const defaultTheme: Theme = 'oriental';

export const themeOptions: { value: Theme; title: string }[] = [
  { value: defaultTheme, title: '东方国风' },
  { value: 'light', title: '专业效率' },
  { value: 'dark', title: '暗色模式' },
];

export function isTheme(value: unknown): value is Theme {
  return themeOptions.some(option => option.value === value);
}

export const palettes = {
  light: {
    background: '#F8FAFC', card: '#FFFFFF', sidebar: '#F1F5F9', border: '#E2E8F0',
    foreground: '#0F172A', muted: '#E9EFF5', 'muted-foreground': '#475569',
    primary: '#2563EB', 'primary-foreground': '#FFFFFF',
    secondary: '#DBEAFE', 'secondary-foreground': '#1E40AF',
    accent: '#E0F2FE', 'accent-foreground': '#075985', highlight: '#0EA5E9',
  },
  oriental: {
    background: '#F7F4EC', card: '#FFFCF5', sidebar: '#F0EBDF', border: '#DDD5C5',
    foreground: '#292E28', muted: '#EAE5D9', 'muted-foreground': '#5F6258',
    primary: '#2E6F4A', 'primary-foreground': '#FFFFFF',
    secondary: '#DFEBDF', 'secondary-foreground': '#24583B',
    accent: '#F5EBD1', 'accent-foreground': '#1A3A5F', highlight: '#C9A44D',
  },
  dark: {
    background: '#0F172A', card: '#24292F', sidebar: '#19212D', border: '#424C59',
    foreground: '#E2E8F0', muted: '#303946', 'muted-foreground': '#AFBAC9',
    primary: '#9BB5DA', 'primary-foreground': '#152235',
    secondary: '#33445B', 'secondary-foreground': '#CDDEEF',
    accent: '#2D4246', 'accent-foreground': '#C2DEDC', highlight: '#48696D',
  },
} satisfies Record<Theme, Record<string, string>>;

export function themeTokens(theme: Theme) {
  const colors = palettes[theme];
  const dark = theme === 'dark';
  return {
    ...colors,
    scrim: dark ? '#080E17' : '#0F172A',
    'card-foreground': colors.foreground,
    popover: colors.card, 'popover-foreground': colors.foreground,
    input: colors.border, ring: colors.primary,
    'status-complete': dark ? '#70CD92' : '#207345',
    'status-pending': dark ? '#FF8983' : '#B63C38',
    'conflict-local': dark ? '#163A30' : '#E2F3E9',
    'conflict-local-foreground': dark ? '#A2E8C4' : '#16593B',
    'conflict-cloud': dark ? '#1B344F' : '#E4EEFC',
    'conflict-cloud-foreground': dark ? '#ACD5FF' : '#194D87',
    destructive: dark ? '#F6A39C' : '#AC3734',
    'destructive-foreground': dark ? '#351817' : '#FFFFFF',
    warning: dark ? '#453729' : '#FFF2D9', 'warning-foreground': dark ? '#F3D3A2' : '#79470E',
  };
}
