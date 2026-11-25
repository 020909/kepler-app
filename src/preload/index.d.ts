import type { KeplerBridge } from '../shared/theme';

declare global {
  interface Window {
    kepler: KeplerBridge;
  }
}

export {};
