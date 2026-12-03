import { useEffect, useState } from 'react';

const KEY = 'tv360hub:theme';
export type Theme = 'light' | 'dark';

const listeners = new Set<(t: Theme) => void>();
const current = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

export function setTheme(t: Theme) {
  document.documentElement.classList.toggle('dark', t === 'dark');
  localStorage.setItem(KEY, t);
  listeners.forEach((l) => l(t));
}

/** const [theme, setTheme, toggle] = useTheme(); */
export function useTheme(): [Theme, (t: Theme) => void, () => void] {
  const [theme, set] = useState<Theme>(current);
  useEffect(() => {
    listeners.add(set);
    return () => void listeners.delete(set);
  }, []);
  return [theme, setTheme, () => setTheme(current() === 'dark' ? 'light' : 'dark')];
}
