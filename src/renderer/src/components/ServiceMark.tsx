import type { JSX } from 'react';
import { Folder, Plug } from 'lucide-react';
import { BrandIcon, type BrandId } from './BrandIcon';
import { KeplerMark } from './KeplerMark';

/** Service ids Kepler uses (MCP presets, model providers) mapped to their marks. */
const BRANDS: Readonly<Record<string, BrandId>> = {
  'hugging-face': 'huggingface',
  huggingface: 'huggingface',
  github: 'github',
  ros2: 'ros',
  wandb: 'wandb',
  mlflow: 'mlflow',
  local: 'ollama',
  ollama: 'ollama',
  lmstudio: 'lmstudio',
  anthropic: 'anthropic',
  openai: 'openai',
  gemini: 'gemini',
  google: 'google',
  openrouter: 'openrouter',
  nim: 'nvidia',
  nvidia: 'nvidia',
};

/** The service's own logo in a quiet tile. Filesystem and Kepler use their own marks; anything unknown, a plug. */
export function ServiceMark({ id, label }: { readonly id: string | null | undefined; readonly label?: string }): JSX.Element {
  const key = (id ?? '').toLowerCase();
  const brand = BRANDS[key];
  return (
    <span className="brand-mark" data-service-mark={key || 'custom'} aria-hidden={label === undefined ? true : undefined} aria-label={label}>
      {brand !== undefined ? (
        <BrandIcon brand={brand} size={18} />
      ) : key === 'filesystem' ? (
        <Folder size={18} strokeWidth={1.6} />
      ) : key === 'kepler' ? (
        <KeplerMark size={18} small title="" />
      ) : (
        <Plug size={17} strokeWidth={1.6} />
      )}
    </span>
  );
}
