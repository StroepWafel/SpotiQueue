import { useAccountTheme } from './AccountThemeProvider.jsx';

export function AccountThemeToolbar() {
  const { theme, compactMode, setTheme, setCompactMode } = useAccountTheme();

  const cycle = () => {
    if (theme === 'light') setTheme('dark');
    else if (theme === 'dark') setTheme('system');
    else setTheme('light');
  };

  return (
    <div className="theme-toolbar">
      <button type="button" onClick={() => setCompactMode(!compactMode)} aria-pressed={compactMode}>
        {compactMode ? 'Compact' : 'Comfort'}
      </button>
      <button type="button" onClick={cycle}>
        Theme: {theme}
      </button>
    </div>
  );
}