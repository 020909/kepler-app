// @vitest-environment node
/**
 * The MJCF reader is deterministic and its output survives JSON.
 *
 * `parse` is called twice on forty generated models, then once more on the serialised contract.
 * The second parse is the important one: the embodiment crosses an IPC boundary as JSON in K2,
 * and a field that changes shape on the way back would be a bug found at the worst moment.
 */
import { describe, expect, it } from 'vitest';
import { parseMjcf } from '../src/shared/embodiment/from-mjcf.ts';

function model(index: number): string {
  const bodies = 1 + (index % 5);
  const parts = [];
  for (let body = 0; body < bodies; body += 1) {
    const kind = (index + body) % 2 === 0 ? 'hinge' : 'slide';
    const range = kind === 'hinge' ? `-${90 + index} ${90 + index}` : `-0.${1 + (index % 9)} 0.${1 + (index % 9)}`;
    parts.push(`<body name="b${body}" pos="0 0 ${0.1 * body}"><joint name="j${body}" type="${kind}" axis="0 0 1" range="${range}"/><geom type="box" size="0.0${1 + (index % 8)} 0.02 0.03"/></body>`);
  }
  return `<mujoco model="prop-${index}"><compiler angle="degree"/><worldbody>${parts.join('')}</worldbody><actuator><position joint="j0" ctrlrange="-1 1"/></actuator></mujoco>`;
}

describe('the MJCF reader is deterministic', () => {
  it('produces the same JSON twice and the same object after a round trip', () => {
    for (let index = 0; index < 40; index += 1) {
      const text = model(index);
      const first = parseMjcf({ file: `p${index}.xml`, text }).embodiment;
      const second = parseMjcf({ file: `p${index}.xml`, text }).embodiment;
      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      const roundTripped = JSON.parse(JSON.stringify(first));
      expect(roundTripped).toEqual(first);
    }
  });
});
