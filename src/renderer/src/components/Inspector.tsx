import type { JSX } from 'react';
import { stationById } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';

function Row({ name, children }: { name: string; children: JSX.Element | string }): JSX.Element {
  return (
    <div className="row">
      <span className="row-key">{name}</span>
      <span className="row-value">{children}</span>
    </div>
  );
}

/**
 * Never empty. It answers about the selection, and where there is no selection it
 * says what it does not know rather than leaving the region blank.
 */
export function Inspector(): JSX.Element {
  const station = stationById(useKeplerStore((state) => state.station));
  const theme = useKeplerStore((state) => state.theme);
  const tempo = useKeplerStore((state) => state.tempo);
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;

  return (
    <aside className="inspector" aria-label="Inspector">
      <section className="inspector-section">
        <p className="inspector-heading">Selection</p>
        <div className="rows">
          <Row name="Station">{station.title}</Row>
          <Row name="Tempo">{tempo === 'take' ? 'Take' : 'Fit'}</Row>
          <Row name="Object">
            <span className="unmeasured">not measured</span>
          </Row>
          <Row name="Playhead">
            <span className="unmeasured">not measured</span>
          </Row>
        </div>
        <p className="inspector-note">
          No object is selected. The inspector answers about whatever is selected, so it states what
          it does not know instead of going blank.
        </p>
      </section>

      <section className="inspector-section">
        <p className="inspector-heading">This build</p>
        <div className="rows">
          <Row name="Theme">{theme === 'dark' ? 'Dark' : 'Light'}</Row>
          <Row name="Step">1 of 18</Row>
          <Row name="Stage">
            <span className="mono">scaffold</span>
          </Row>
        </div>
      </section>

      <p className="inspector-foot mono">
        {`kepler ${bridge?.version ?? '0.1.0'} \u00b7 ${bridge?.platform ?? 'unknown platform'}`}
      </p>
    </aside>
  );
}
