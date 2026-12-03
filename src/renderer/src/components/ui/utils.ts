import { type CxOptions, cx } from 'class-variance-authority';
import { twMerge } from 'tailwind-merge';

/** Join class names and let the later Tailwind utility win, as T3 Code's `cn` does. */
export function cn(...inputs: CxOptions): string {
  return twMerge(cx(inputs));
}
