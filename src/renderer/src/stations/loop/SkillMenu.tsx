import type { JSX } from 'react';
import type { SlashSkill } from './skill-slash';

/** The `/` list above the composer: one row per skill, the current one filled, Enter or a click picks. */
export function SkillMenu({
  skills,
  current,
  onPick,
  onHover,
  label = 'Skills',
  sigil = '/',
}: {
  readonly skills: readonly SlashSkill[];
  /** K31: the same menu lists `@` mentions; its heading and the character before each id. */
  readonly label?: string;
  readonly sigil?: string;
  readonly current: number;
  readonly onPick: (skill: SlashSkill) => void;
  readonly onHover: (index: number) => void;
}): JSX.Element {
  return (
    <div className="loop-slash" role="listbox" id="loop-slash" aria-label={label} data-loop-slash={sigil === '/' ? '' : 'mention'}>
      <p className="loop-slash-label">{label}</p>
      {skills.length === 0 ? <p className="loop-slash-empty">{sigil === '/' ? 'No skill matches' : 'Nothing matches'}</p> : null}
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
          <span className="loop-slash-id">{`${sigil}${skill.id}`}</span>
          <span className="loop-slash-desc clamp-1">{skill.description}</span>
        </div>
      ))}
    </div>
  );
}
