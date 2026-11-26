import { useCallback, useEffect, useState, type JSX } from 'react';
import { refusalSentence } from '../../../../shared/refusal';
import { activeVariation, parseTaskCard, teleprompterLine, type TaskCard } from '../../../../shared/task-card';

/**
 * The task card as a live protocol during a take: the goal in one sentence, the variation points as
 * chips, and the counter that says which take this is and what to change for the next one.
 *
 * The card is read from disk rather than typed in here, because the point of a written card is that
 * it is written before the take and read while the arm moves. A card that cannot be read says why in
 * the card's own words — which field is missing, and what the card wanted — rather than showing an
 * empty block that looks like a task with no protocol.
 *
 * The counter is driven by the rig's own episode number, so `variation 4 of 8` is a claim about the
 * take the arm is actually on rather than about how many times this window has rendered.
 */
export function Teleprompter({ episode }: { readonly episode: number }): JSX.Element {
  const [card, setCard] = useState<TaskCard | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const load = useCallback(async () => {
    const bridge = window.kepler;
    if (bridge?.rigCard === undefined) {
      setRefusal('this window has no bridge to the task card');
      return;
    }
    try {
      const answer = await bridge.rigCard();
      if (!answer.ok) {
        setRefusal(answer.refusal);
        setCard(null);
        return;
      }
      const parsed = parseTaskCard(answer.value.text);
      if (!parsed.ok) {
        setRefusal(parsed.refusal);
        setCard(null);
        setSource(answer.value.path);
        return;
      }
      setCard(parsed.card);
      setSource(answer.value.path);
      setRefusal(null);
    } catch (error) {
      setRefusal(refusalSentence(error));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (card === null) {
    return (
      <div className="teleprompter" data-teleprompter={refusal === null ? 'loading' : 'refused'}>
        <p className="teleprompter-refusal" role="alert" data-teleprompter-refusal={refusal === null ? undefined : 'set'}>
          {refusal ?? 'reading the task card'}
        </p>
        {refusal === null ? null : (
          <button type="button" className="teleprompter-retry" onClick={() => void load()} data-teleprompter-retry>
            read the card again
          </button>
        )}
      </div>
    );
  }

  const active = activeVariation(card, episode);
  return (
    <div className="teleprompter" data-teleprompter="card" data-teleprompter-task={card.task}>
      <p className="teleprompter-goal" data-teleprompter-goal>
        {card.goal}
      </p>
      <ol className="teleprompter-chips" data-teleprompter-chips>
        {card.variations.map((variation, index) => (
          <li
            key={variation.id}
            className="teleprompter-chip"
            data-teleprompter-chip={variation.id}
            data-teleprompter-active={index === active ? 'yes' : 'no'}
          >
            {variation.label}
          </li>
        ))}
      </ol>
      <p className="teleprompter-counter mono" data-teleprompter-counter>
        {teleprompterLine(card, episode)}
      </p>
      <p className="teleprompter-objects mono" data-teleprompter-objects>
        {card.objects.length === 0 ? 'the card names no objects' : card.objects.join(' · ')}
      </p>
      {source === null ? null : (
        <p className="teleprompter-source mono" data-teleprompter-source>
          {source.split('/').slice(-2).join('/')}
        </p>
      )}
    </div>
  );
}
