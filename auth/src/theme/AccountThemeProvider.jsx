import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  fetchAccountThemeFromSession,
  persistAccountTheme,
  readLocalCompact,
  readLocalTheme,
  writeLocalCompact,
  writeLocalTheme
} from '../../../shared/accountThemeApi.js';
import { applyAccountThemeToDocument } from '../../../shared/applyAccountTheme.js';

const ThemeContext = createContext({
  theme: 'system',
  compactMode: false,
  setTheme: () => {},
  setCompactMode: () => {}
});

export function AccountThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => readLocalTheme());
  const [compactMode, setCompactModeState] = useState(() => readLocalCompact());
  const accountSyncRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const remote = await fetchAccountThemeFromSession();
      if (cancelled) return;
      if (remote) {
        accountSyncRef.current = true;
        setThemeState(remote.theme);
        setCompactModeState(remote.compactMode);
        writeLocalTheme(remote.theme);
        writeLocalCompact(remote.compactMode);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    applyAccountThemeToDocument(theme, compactMode);
    document.body.dataset.theme = theme;
  }, [theme, compactMode]);

  const persistRemote = useCallback(async (nextTheme, nextCompact) => {
    if (!accountSyncRef.current) return;
    try {
      await persistAccountTheme({ theme: nextTheme, compactMode: nextCompact });
    } catch {
      /* ignore */
    }
  }, []);

  const setTheme = useCallback(
    (next) => {
      writeLocalTheme(next);
      setThemeState(next);
      void persistRemote(next, compactMode);
    },
    [compactMode, persistRemote]
  );

  const setCompactMode = useCallback(
    (next) => {
      writeLocalCompact(next);
      setCompactModeState(next);
      void persistRemote(theme, next);
    },
    [persistRemote, theme]
  );

  return (
    <ThemeContext.Provider value={{ theme, compactMode, setTheme, setCompactMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useAccountTheme() {
  return useContext(ThemeContext);
}