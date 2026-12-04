import type { JSX } from 'react';
import { Sparkles } from 'lucide-react';
import type { SlashSkill } from './skill-slash';

/** The `/` list above the composer: one row per skill, the current one filled, Enter or a click picks. */
export function SkillMenu({
  skills,
  current,
  onPick,
  onHover,
}: {
  readonly skills: readonly SlashSkill[];
  readonly current: number;
  readonly onPick: (skill: SlashSkill) => void;
  readonly onHover: (index: number) => void;
}): JSX.Element {
  return (
    <div className="loop-slash" role="listbox" id="loop-slash" aria-label="Skills" data-loop-slash>
      <p className="loop-slash-label">Skills</p>
      {skills.length === 0 ? <p className="loop-slash-empty">No skill matches</p> : null}
      {skills.map((skill, index) => (
        <div
          key={skill.id}
          id={`loop-slash-${skill.id}`}
          role="option"
          aria-selected={index === current}
          className={`loop-slash-row${index === current ? ' is-current' : ''}`}
          data-loop-slash-skill={skill.id}
          title={skill.description}
          onMouseDown={(event) => {
            event.preventDefault();
            onPick(skill);
          }}
          onMouseEnter={() => onHover(index)}
        >
          <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
          <span className="loop-slash-id">{`/${skill.id}`}</span>
          <span className="loop-slash-desc clamp-1">{skill.description}</span>
        </div>
      ))}
    </div>
  );
}
