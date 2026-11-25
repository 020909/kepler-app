import type { KeplerBridge } from '../shared/bridge.ts';

declare global {
  interface Window {
    kepler: KeplerBridge;
  }
}

export {};
