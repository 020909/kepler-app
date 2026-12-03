import type { JSX } from 'react';
import { KeplerMark } from '../../components/KeplerMark';

/**
 * The mark at the four sizes the product draws it, side by side, each one measured.
 *
 * This is its own section file rather than a row in the kit's inventory: the kit is the twenty
 * primitives a station is built from, and the logo is not one of them. The section exists so the
 * four sizes can be seen against each other — a 16 px mark that reads and a 16 px mark that closes
 * look identical in a spec and different on the screen — and so `tests/logo.test.tsx` has a place
 * to read each one's box from.
 *
 * The sizes are the ones the brief names: the rail's 20 px, Home's 48 px, the 16 px a favicon-sized
 * mark lands at, and 32 px for a 2x rail on a retina screen. The 16 and 20 ask for the small
 * variant, whose interlock is opened; 24 and 32 take the canonical one.
 */
export const LOGO_SIZES = [
  { size: 16, small: true, ground: 'dark' },
  { size: 20, small: true, ground: 'dark' },
  { size: 24, small: false, ground: 'dark' },
  { size: 32, small: false, ground: 'dark' },
] as const;

export function LogoSection(): JSX.Element {
  return (
    <section className="gal-section" id="gal-logo" data-gallery-section="logo">
      <div className="gal-section-head">
        <span className="gal-index" data-mono="number">
          21
        </span>
        <h2 className="gal-section-title">Logo</h2>
        <span className="gal-count" data-gallery-count="logo" data-mono="number">
          {LOGO_SIZES.length} sizes
        </span>
      </div>
      <p className="gal-section-statement">
        Two interlocking glyphs, every corner one radius, drawn from the source's own grid. Sixteen and
        twenty take the small variant, where the channel between the glyphs is opened so it survives at
        one-to-one; twenty-four and thirty-two take the canonical mark.
      </p>
      <div className="gal-grid">
        {LOGO_SIZES.map((specimen) => (
          <figure
            key={specimen.size}
            className="gal-specimen"
            data-kit-specimen
            data-kit-component="logo"
            data-kit-state={`${specimen.size}px`}
            data-logo-specimen
            data-logo-size={specimen.size}
          >
            <figcaption className="gal-label">
              {specimen.size} px{specimen.small ? ' · small' : ''}
            </figcaption>
            <div className="gal-stage">
              <span className="gal-logo-pad" data-logo-box style={{ width: specimen.size, height: specimen.size }}>
                <KeplerMark size={specimen.size} small={specimen.small} />
              </span>
            </div>
          </figure>
        ))}
      </div>
    </section>
  );
}
