import { useEffect, type JSX } from 'react';
import { Badge, Button, IconButton, StatusBar, Table, Tabs, TextField, TreeRow } from '../../components/kit';
import { KIT_COMPONENTS } from '../../components/kit/registry';
import { SPECIMENS } from './gallery-specimens';
import { LOGO_SIZES, LogoSection } from './gallery-logo';
import type { GalleryRoute } from './gallery-route';

/**
 * The gallery: every primitive in every state, on one page, in one theme at a time, with the two
 * themes side by side at the top where the difference is worth seeing before anything else.
 *
 * It is a dev route and not a station. `STATIONS` does not name it, so the rail has no entry and a
 * person cannot arrive here by clicking; `galleryRoute()` mounts it only when the document was
 * loaded with `#gallery=` in its hash. What it is for is the owner's eye and the capture harness:
 * the kit is what every K25 screen will be made of, so the kit is the thing that has to be shown
 * rather than described.
 *
 * Three things make the page honest rather than decorative:
 *
 * - Every specimen is labelled with the state it is in, and the label is the same string the
 *   registry asks for, so a state cannot be drawn twice and called two things.
 * - The manifest in the DOM is the registry's own list. The capture probe reads it and checks each
 *   (component, state) pair against a node in the frame — a picture of a gallery that skipped a
 *   state fails the run instead of looking complete.
 * - A specimen shows a pseudo-class by declaration, not by imitation: `state="hover"` puts
 *   `data-kit-state='hover'` on the control and the stylesheet declares that beside `.k-btn:hover`.
 */

export interface GalleryStationProps {
  readonly route: GalleryRoute;
}

/** What the probe reads: the registry, in the page, so the frame and the inventory agree. */
const MANIFEST = {
  step: 'K21.14',
  theme: 'both',
  components: KIT_COMPONENTS.map((component) => ({ name: component.name, title: component.title, states: component.states })),
  logos: LOGO_SIZES.map((specimen) => ({ size: specimen.size, small: specimen.small, variants: specimen.small ? ['small'] : ['canonical'] })),
} as const;

export function GalleryStation({ route }: GalleryStationProps): JSX.Element {
  /**
   * The document's theme, for the ground behind the page. The page sets it on itself as well, so a
   * light gallery is light from the window edge inward instead of white cards on a black body.
   */
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', route.theme);
    return () => document.documentElement.removeAttribute('data-theme');
  }, [route.theme]);

  /**
   * The anchor, because the kit is taller than a window. A capture that names a section gets that
   * section at the top of the frame; the scroll is settled before the harness asks for its frame.
   */
  useEffect(() => {
    if (route.anchor === null) return;
    const section = document.getElementById(`gal-${route.anchor}`);
    if (section === null) return;
    section.scrollIntoView({ block: 'start' });
  }, [route.anchor]);

  const stateCount = KIT_COMPONENTS.reduce((total, component) => total + component.states.length, 0);

  return (
    <div className="gal" data-theme={route.theme} data-gallery-theme={route.theme}>
      <header className="gal-head" data-gallery-head>
        <div className="gal-head-text">
          <h1 className="gal-title">The kit</h1>
          <div className="gal-subhead">
            <p className="gal-statement">
              Every primitive K25 builds a screen from, in every state it has. A specimen is the real component; the
              pseudo-class states are declared beside the live selector, so the still frame is the state rather than an
              imitation of it.
            </p>
            <p className="gal-meta">
              <span data-gallery-theme-label>{route.theme}</span>
              {' · '}
              {KIT_COMPONENTS.length} primitives · {stateCount} states · dev route
            </p>
          </div>
        </div>
      </header>

      {/* The inventory, in the page. The probe reads this and checks the frame against it. */}
      <div id="gallery-manifest" className="gal-manifest" data-gallery-manifest={JSON.stringify(MANIFEST)} hidden />

      <section className="gal-themes" data-gallery-side-by-side aria-label="Both themes">
        <ThemeIsland theme="dark" />
        <ThemeIsland theme="light" />
      </section>

      {KIT_COMPONENTS.map((component, index) => {
        const specimens = SPECIMENS[component.name];
        return (
          <section key={component.name} className="gal-section" id={`gal-${component.name}`} data-gallery-section={component.name}>
            <div className="gal-section-head">
              <span className="gal-index" data-mono="number">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h2 className="gal-section-title">{component.title}</h2>
              <span className="gal-count" data-gallery-count={component.name} data-mono="number">
                {specimens.length} of {component.states.length} states
              </span>
            </div>
            <p className="gal-section-statement">{component.statement}</p>
            <div className="gal-grid">
              {specimens.map((specimen) => (
                <figure
                  key={specimen.state}
                  className="gal-specimen"
                  data-kit-specimen
                  data-kit-component={component.name}
                  data-kit-state={specimen.state}
                >
                  <figcaption className="gal-label">{specimen.state}</figcaption>
                  <div className="gal-stage">{specimen.node}</div>
                </figure>
              ))}
            </div>
          </section>
        );
      })}

      <LogoSection />
    </div>
  );
}

/**
 * One theme, one island.
 *
 * `data-theme` on an element is the whole mechanism: the generated stylesheet carries the same values
 * element-scoped as it does at the root, so a light island inside a dark page is one attribute and
 * the tokens inside it resolve to the other palette. This is the only place on the page where both
 * themes are visible at once, which is exactly where it is worth it.
 */
function ThemeIsland({ theme }: { readonly theme: 'dark' | 'light' }): JSX.Element {
  return (
    <div className="gal-island" data-theme={theme} data-gallery-island={theme}>
      <p className="gal-island-label">
        {theme}
        <span className="gal-island-note">same components, same tokens</span>
      </p>
      <div className="gal-island-row">
        <Button variant="primary" size="sm">Open a folder</Button>
        <Button size="sm">Recompute</Button>
        <IconButton label="Settings" icon="settings" />
      </div>
      <div className="gal-island-row">
        <Badge tone="pass">pass</Badge>
        <Badge tone="warn">near limit</Badge>
        <Badge tone="fail">fail</Badge>
        <Badge tone="info" variant="dot">live</Badge>
      </div>
      <div className="gal-island-row">
        <TextField label="Root" value="/lab/lerobot/pusht" mono="path" />
        <Tabs label="Views" items={[{ label: 'Report' }, { label: 'Scene' }]} selectedIndex={0} />
      </div>
      <TreeRow label="episode_000001.parquet" level={3} selected meta="3.8 MB" mono="path" />
      <Table
        caption="Two rows, to show the ladder in both themes"
        columns={[{ title: 'Episode' }, { title: 'Frames', numeric: true }]}
        rows={[['pusht-0', '1,200'], ['pusht-1', '900']]}
        selectedRow={0}
      />
      <StatusBar segments={[{ label: 'pusht' }, { label: 'checks passed', tone: 'pass' }]} />
    </div>
  );
}
