import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DESIGN_UNKNOWN,
  designLine,
  membershipLine,
  sampleLine,
  statesByFailure,
  validityLines,
  type SampleState,
} from '../src/renderer/src/stations/compare/design.ts';
import { DESIGN_FIXTURES, designFromHash } from '../src/renderer/src/stations/compare/design-fixtures.ts';
import { DesignBlock } from '../src/renderer/src/stations/compare/DesignBlock.tsx';
import { SamplePanel } from '../src/renderer/src/stations/compare/SamplePanel.tsx';
import { CompareStation } from '../src/renderer/src/stations/compare/CompareStation.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DESIGN = DESIGN_FIXTURES.designed.design!;
const SAMPLE = DESIGN_FIXTURES.designed.sample;

describe('the design is eight fields in one line', () => {
  it('reads as the block under the number, unit and nesting included', () => {
    expect(designLine(DESIGN, 40)).toBe(
      '50 per arm \u00b7 paired on 40 states \u00b7 Wilson 95 \u00b7 strata task 4, rig 2 \u00b7 resolves 11 pp \u00b7 states nested in rigs',
    );
    // An unpaired design says so rather than borrowing the paired phrasing.
    expect(designLine({ ...DESIGN, pairing: 'unpaired' }, 40)).toContain('unpaired');
    expect(designLine({ ...DESIGN, pairing: 'single-arm' }, 40)).toContain('single arm');
  });

  it('carries membership as the one sentence a person repeats', () => {
    expect(membershipLine({ scored: 41, total: 50, quarantined: 4, notRun: 5 })).toBe(
      '41/50 scored \u00b7 4 quarantined \u00b7 5 not run',
    );
  });

  it('names the sample, its rig and its version', () => {
    expect(sampleLine(SAMPLE)).toBe('sample/libero-object-r3 \u00b7 40 states \u00b7 rig A \u00b7 v3 2026-11-14');
  });
});

describe('the three things that make a sample valid', () => {
  const line = (id: string) => validityLines(SAMPLE).find((entry) => entry.id === id)!;

  it('says held out in words, and shouts when the states were trained on', () => {
    expect(line('held-out').sentence).toBe('held out: yes');
    expect(line('held-out').trouble).toBe(false);

    const trained = validityLines(DESIGN_FIXTURES['not-held-out'].sample);
    const held = trained.find((entry) => entry.id === 'held-out')!;
    expect(held.sentence).toBe('held out: no. every state here was trained on');
    expect(held.trouble).toBe(true);
  });

  it('refuses to guess a fact the record does not carry', () => {
    const unknown = validityLines(DESIGN_FIXTURES.unknown.sample);
    expect(unknown.find((entry) => entry.id === 'held-out')!.sentence).toContain('held out: unknown');
    expect(unknown.find((entry) => entry.id === 'held-out')!.trouble).toBe(true);
    const revision = unknown.find((entry) => entry.id === 'revision')!;
    expect(revision.sentence).toContain('candidate revision: unknown');
    expect(revision.trouble).toBe(true);
  });

  it('says which revision the states came from, and keeps the instructions in the panel', () => {
    expect(line('revision').sentence).toBe('candidate revision: no state came from kepler/pusht-20@a11f3c9');
    expect(line('revision').trouble).toBe(false);
    const contaminated = validityLines(DESIGN_FIXTURES['not-held-out'].sample);
    expect(contaminated.find((entry) => entry.id === 'revision')!.sentence).toContain(
      '40 of the 40 states came from kepler/pusht-20@a11f3c9',
    );
    // A reference set without the instructions its states were performed under is half a sample.
    expect(line('instructions').sentence).toContain('pick the object named in the prompt');
  });
});

describe('the state list is read by failure, not by index', () => {
  it('sorts descending by how often the candidate failed, and by index on a tie', () => {
    const states: SampleState[] = [
      { id: 'c', index: 2, failures: 1, trials: 12, thumbnail: null, frame: null },
      { id: 'a', index: 0, failures: 5, trials: 12, thumbnail: null, frame: null },
      { id: 'd', index: 3, failures: 1, trials: 12, thumbnail: null, frame: null },
      { id: 'b', index: 1, failures: 5, trials: 12, thumbnail: null, frame: null },
    ];
    expect(statesByFailure(states).map((state) => state.id)).toEqual(['a', 'b', 'c', 'd']);
    // The fixture itself is generated with distinct counts, so a wrong order shows.
    const sorted = statesByFailure(SAMPLE.states);
    expect(sorted[0].failures).toBeGreaterThanOrEqual(sorted[sorted.length - 1].failures);
  });
});

describe('the two surfaces', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.location.hash = '';
    vi.restoreAllMocks();
  });

  it('marks a number with no design as designed by nobody, permanently', () => {
    act(() => root.render(<DesignBlock design={null} sampleCount={40} membership={null} />));
    expect(container.querySelector('.design')?.getAttribute('data-design')).toBe('unknown');
    expect(container.querySelector('.design-line')?.textContent).toBe(DESIGN_UNKNOWN);
    expect(container.querySelector('[data-membership]')).toBeNull();

    act(() => root.render(<DesignBlock design={DESIGN} sampleCount={40} membership={DESIGN_FIXTURES.designed.membership} />));
    expect(container.querySelector('.design')?.getAttribute('data-design')).toBe('known');
    expect(container.querySelector('.design-line')?.textContent).toBe(designLine(DESIGN, 40));
    expect(container.querySelector('[data-membership]')?.textContent).toContain('41/50 scored');
  });

  it('names the unit and the nesting in the line a person reads, and says when nobody did', () => {
    act(() => root.render(<DesignBlock design={DESIGN} sampleCount={40} membership={null} />));
    expect(container.querySelector('.design-line')?.textContent).toContain('states nested in rigs');

    act(() =>
      root.render(<DesignBlock design={{ ...DESIGN, unit: null, nesting: null }} sampleCount={40} membership={null} />),
    );
    expect(container.querySelector('.design-line')?.textContent).toContain('unit and nesting not stated');
  });

  it('prints why the membership is not there, instead of an empty line', () => {
    act(() =>
      root.render(
        <DesignBlock
          design={DESIGN}
          sampleCount={40}
          membership={null}
          membershipNote="no evaluation on this folder names the episodes this number was scored over"
        />,
      ),
    );
    const note = container.querySelector('[data-membership="unjoined"]');
    expect(note?.textContent).toBe('no evaluation on this folder names the episodes this number was scored over');
    // The block still says the number had a design: the two facts are separate.
    expect(container.querySelector('.design')?.getAttribute('data-design')).toBe('known');
  });

  it('reads the count it is given rather than one it invents', () => {
    act(() => root.render(<DesignBlock design={DESIGN} sampleCount={12} membership={null} />));
    expect(container.querySelector('.design-line')?.textContent).toContain('paired on 12 states');
  });

  it('asks the sample panel for the reason each episode is out, and offers the recording', () => {
    const open = vi.fn();
    act(() => root.render(<SamplePanel sample={SAMPLE} onOpenRecording={open} />));
    const rows = [...container.querySelectorAll('.sample-exclusion')];
    expect(rows).toHaveLength(SAMPLE.excluded.length);
    expect(rows[0].textContent).toContain('the camera stalls and the frame repeats');

    act(() => (rows[0].querySelector('.sample-exclusion-open') as HTMLButtonElement).click());
    expect(open).toHaveBeenCalledWith(SAMPLE.excluded[0].episode);
  });

  it('says there is no recording to open rather than offering a dead button', () => {
    act(() => root.render(<SamplePanel sample={SAMPLE} />));
    const button = container.querySelector('.sample-exclusion-open') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe('no recording to open');
  });

  it('puts a frame nobody could read into words instead of a blank', () => {
    // Nothing in this build reads a sample's frames yet, so every slot says so rather
    // than showing a blank that looks like a picture of a dark room.
    act(() => root.render(<SamplePanel sample={SAMPLE} onOpenRecording={() => {}} />));
    const missing = container.querySelectorAll('.sample-thumb-missing');
    expect(missing.length).toBe(SAMPLE.states.length);
    expect(missing[0].textContent).toBe('no frame');

    // And a frame the reader did produce is drawn, at the slot's own size.
    const oneFrame = {
      ...SAMPLE,
      states: [{ ...SAMPLE.states[0], thumbnail: 'data:image/png;base64,iVBORw0KGgo=' }],
    };
    act(() => root.render(<SamplePanel sample={oneFrame} onOpenRecording={() => {}} />));
    expect((container.querySelector('.sample-thumb-image') as HTMLImageElement).getAttribute('src')).toBe(
      'data:image/png;base64,iVBORw0KGgo=',
    );
    expect(container.querySelector('.sample-thumb-missing')).toBeNull();
  });

  it('puts the design and the sample under the number on the replay station', () => {
    window.location.hash = '#design=not-held-out';
    act(() => root.render(<CompareStation />));
    expect(container.querySelector('.design')?.getAttribute('data-design')).toBe('known');
    const trouble = container.querySelector('.sample-validity-row[data-trouble="yes"]');
    expect(trouble?.textContent).toBe('held out: no. every state here was trained on');
    expect(container.querySelector('.sample-line')?.textContent).toBe(sampleLine(DESIGN_FIXTURES['not-held-out'].sample));
  });

  it('says the design is unrecorded when nothing names one, rather than showing a fixture as fact', () => {
    act(() => root.render(<CompareStation />));
    expect(container.querySelector('.design')?.getAttribute('data-design')).toBe('unknown');
    // The block still refuses to invent a design; the sentence is now about the folder, because a
    // station with no dataset open cannot know whether a design exists somewhere else.
    expect(container.querySelector('.design-note')?.textContent).toContain(
      'no dataset is open, so this number has no sample and no design to be read beside',
    );
    expect(container.querySelector('.sample')).toBeNull();
  });

  it('hashes to the four fixture states, and to nothing for an unknown name', () => {
    expect(designFromHash('#design=not-held-out')?.sample.validity.heldOut).toBe(false);
    expect(designFromHash('#design=unknown')?.design).toBeNull();
    expect(designFromHash('#design=nonsense')).toBeNull();
  });
});
