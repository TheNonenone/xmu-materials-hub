import { useEffect, useState } from 'react';

export type Theme = 'paper' | 'eye' | 'dark';

const ORDER: Theme[] = ['paper', 'eye', 'dark'];
const LABEL: Record<Theme, string> = { paper: '纸白', eye: '护眼', dark: '夜间' };
const ICON: Record<Theme, string> = { paper: '◐', eye: '◑', dark: '◒' };

function current(): Theme {
  if (typeof document === 'undefined') return 'paper';
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'eye' || attr === 'dark' ? attr : 'paper';
}

export function applyTheme(theme: Theme): void {
  if (theme === 'paper') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem('cd-theme', theme);
  } catch {
    /* ignore */
  }
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(current);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return (
    <button
      type="button"
      className="theme-btn"
      title="切换页面风格"
      onClick={() => {
        const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]!;
        setTheme(next);
      }}
    >
      <span aria-hidden>{ICON[theme]}</span>
      {LABEL[theme]}
    </button>
  );
}
