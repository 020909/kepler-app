import { useEffect, type JSX } from 'react';
import { THEME_ATTRIBUTE } from '@renderer/design/tokens';
import { useKeplerStore } from '@renderer/state/store';
import { Inspector } from './components/Inspector';
import { IterationStrip } from './components/IterationStrip';
import { Rail } from './components/Rail';
import { StationSurface } from './components/StationSurface';

export function App(): JSX.Element {
  const theme = useKeplerStore((state) => state.theme);

  useEffect(() => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, theme);
    window.kepler?.setTheme(theme);
  }, [theme]);

  return (
    <div className="shell">
      <Rail />
      <div className="column">
        <IterationStrip />
        <StationSurface />
      </div>
      <Inspector />
    </div>
  );
}
