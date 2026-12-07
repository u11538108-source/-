import React, { createContext, useContext } from 'react';
import { TextStyle } from 'react-native';

export type ThemeMode = 'light' | 'dark';

export const LIGHT_COLORS = {
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceAlt: '#F1F5F9',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  ink: '#0F172A',
  inkSecondary: '#475569',
  inkMuted: '#64748B',
  inkSubtle: '#94A3B8',
  primary: '#0F172A',
  primaryText: '#FFFFFF',
  accent: '#0D9488',
  accentText: '#0F766E',
  accentSoft: '#CCFBF1',
  accentBg: '#F0FDFA',
  accentBright: '#86F2E4',
  red: '#DC2626',
  redDark: '#B91C1C',
  redBg: '#FEF2F2',
  redBorder: '#FECACA',
  amber: '#D97706',
  amberDark: '#B45309',
  amberBg: '#FFFBEB',
  amberBorder: '#FDE68A',
  green: '#059669',
  greenDark: '#047857',
  greenBg: '#ECFDF5',
  greenBorder: '#A7F3D0',
  indigo: '#4F46E5',
  indigoDark: '#4338CA',
  indigoBg: '#EEF2FF',
  indigoBorder: '#C7D2FE',
  white: '#FFFFFF',
} as const;

export const DARK_COLORS = {
  bg: '#090D16',
  surface: '#111827',
  surfaceAlt: '#1E293B',
  border: '#273244',
  borderStrong: '#334155',
  ink: '#F1F5F9',
  inkSecondary: '#CBD5E1',
  inkMuted: '#94A3B8',
  inkSubtle: '#64748B',
  primary: '#0D9488',
  primaryText: '#FFFFFF',
  accent: '#14B8A6',
  accentText: '#5EEAD4',
  accentSoft: '#134E4A',
  accentBg: '#042F2E',
  accentBright: '#5EEAD4',
  red: '#EF4444',
  redDark: '#FCA5A5',
  redBg: '#2A1215',
  redBorder: '#7F1D1D',
  amber: '#F59E0B',
  amberDark: '#FCD34D',
  amberBg: '#271A0A',
  amberBorder: '#78350F',
  green: '#10B981',
  greenDark: '#6EE7B7',
  greenBg: '#08261E',
  greenBorder: '#065F46',
  indigo: '#818CF8',
  indigoDark: '#C7D2FE',
  indigoBg: '#1E1B4B',
  indigoBorder: '#3730A3',
  white: '#FFFFFF',
} as const;

export type ThemeColors = { [K in keyof typeof LIGHT_COLORS]: string };

export const COLORS: ThemeColors = LIGHT_COLORS;

export interface ThemeContextValue {
  mode: ThemeMode;
  colors: ThemeColors;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
}

export const ThemeContext = createContext<ThemeContextValue>({
  mode: 'light',
  colors: LIGHT_COLORS,
  setMode: () => undefined,
  toggleMode: () => undefined,
});

export function useAppTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export const TABULAR_NUMS: TextStyle = {
  fontVariant: ['tabular-nums'],
};
