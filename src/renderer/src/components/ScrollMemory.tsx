import { useEffect, useLayoutEffect, useRef, type JSX, type ReactNode } from 'react';
import { readOffset, restoreOffset, writeOffset, type ScrollPlace } from '@renderer/design/scroll-memory';

/**
 * A panel that remembers where it was scrolled to.
 *
 * The restore happens in a layout effect, before the browser paints the panel's content, so a long
 * list does not flash its top and then jump. A scroll event writes the offset back through a ref,
 * so the handler never needs re-registering and the write cannot capture a stale place.
 */
export function ScrollMemory(props: {
  readonly place: ScrollPlace;
  readonly children: ReactNode;
  readonly className?: string;
  readonly testId?: string;
}): JSX.Element {
  const box = useRef<HTMLDivElement | null>(null);
  const place = useRef(props.place);
  place.current = props.place;

  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const stored = readOffset(globalThis.localStorage, props.place);
    if (stored > 0) {
      element.scrollTop = restoreOffset(stored, element.scrollHeight, element.clientHeight);
    }
  }, [props.place.project, props.place.station, props.place.panel]);

  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const onScroll = (): void => writeOffset(globalThis.localStorage, place.current, element.scrollTop);
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => element.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div
      ref={box}
      className={props.className}
      data-scroll-memory={props.testId ?? props.place.panel}
      style={{ overflow: 'auto', minHeight: 0 }}
    >
      {props.children}
    </div>
  );
}
