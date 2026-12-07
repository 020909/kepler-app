import { useEffect, type JSX } from 'react';
import { initialsOf } from '../../../shared/account';
import { useAccount } from '@renderer/state/account';

/** The person, as Cursor and Antigravity show them at the foot of the sidebar: avatar and name. */
export function Avatar({ name, email, avatar, size = 22 }: { readonly name: string | null; readonly email: string | null; readonly avatar: string | null; readonly size?: number }): JSX.Element {
  return (
    <span className="account-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden="true">
      {avatar === null ? initialsOf({ name, email }) : <img src={avatar} alt="" />}
    </span>
  );
}

export function AccountChip(): JSX.Element {
  const account = useAccount((state) => state.account);
  const refresh = useAccount((state) => state.refresh);
  const openSheet = useAccount((state) => state.openSheet);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (account?.state === 'signed-in') {
    const { user } = account;
    return (
      <button
        type="button"
        className="rail-station account-chip"
        data-rail-account="signed-in"
        title={user.email ?? user.name ?? 'Your account'}
        onClick={() => window.dispatchEvent(new CustomEvent('kepler:open-settings', { detail: { section: 'settings-profile' } }))}
      >
        <Avatar name={user.name} email={user.email} avatar={user.avatar} size={18} />
        <span className="rail-label">{user.name ?? user.email ?? 'Account'}</span>
        <span className="account-beta">Beta</span>
      </button>
    );
  }
  return (
    <button type="button" className="rail-station account-chip" data-rail-account={account?.state ?? 'reading'} aria-label="Sign in" title="Sign in" onClick={openSheet}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <circle cx="8" cy="5.5" r="2.75" />
        <path d="M2.75 13.5c.9-2.4 2.9-3.6 5.25-3.6s4.35 1.2 5.25 3.6" strokeLinecap="round" />
      </svg>
      <span className="rail-label">Sign in</span>
    </button>
  );
}
