import { describe, expect, it } from 'vitest';
import { matchSkills, skillPrompt, slashQuery } from '../src/renderer/src/stations/loop/skill-slash.ts';

const SKILLS = [
  { id: 'audit-urdf', title: 'Audit URDF', description: 'Check a robot description.' },
  { id: 'set-up-ab', title: 'Set up A/B', description: 'Compare two configurations.' },
  { id: 'preflight-hardware', title: 'Preflight hardware', description: 'Checks before arming.' },
];

describe('slash skills in the composer (K30)', () => {
  it('opens only while the id is being typed at the start', () => {
    expect(slashQuery('/')).toBe('');
    expect(slashQuery('/aud')).toBe('aud');
    expect(slashQuery('/audit-urdf now')).toBeNull();
    expect(slashQuery('check /aud')).toBeNull();
  });

  it('ranks a prefix match before a contained one', () => {
    expect(matchSkills(SKILLS, '').length).toBe(3);
    expect(matchSkills(SKILLS, 'a').map((skill) => skill.id)).toEqual(['audit-urdf', 'set-up-ab', 'preflight-hardware']);
    expect(matchSkills(SKILLS, 'hard').map((skill) => skill.id)).toEqual(['preflight-hardware']);
    expect(matchSkills(SKILLS, 'zzz')).toEqual([]);
  });

  it('asks the agent to run a known skill, with the rest as context', () => {
    expect(skillPrompt('/audit-urdf', SKILLS)).toContain('run_skill with name "audit-urdf"');
    expect(skillPrompt('/audit-urdf the so101 arm', SKILLS)).toContain('Context: the so101 arm');
  });

  it('never swallows a sentence whose slash names no skill', () => {
    expect(skillPrompt('/unknown thing', SKILLS)).toBeNull();
    expect(skillPrompt('pick up the cup', SKILLS)).toBeNull();
  });
});
