import type { ComponentProps, ReactNode } from 'react';
import { cn } from './utils';

/*
 * Settings layout, ported from T3 Code's `settingsLayout.tsx` and `SettingsGroup.tsx` (MIT, see
 * NOTICE.md): a section is a title over one grouped card, and a row is the setting's name and one
 * line on the left with its control on the right. The class lists are T3's; T3's scope, policy and
 * search machinery is left out because Kepler has one machine and no organisation policy.
 */

export function SettingsGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="settings-group"
      {...props}
      className={cn(
        'relative overflow-visible rounded-xl border border-border bg-card/40 text-foreground',
        '*:not-first:border-t *:not-first:border-border [&>[data-slot=settings-row]]:rounded-none',
        className,
      )}
    />
  );
}

export function SettingsSection({
  title,
  icon,
  headerAction,
  children,
  className,
  ...props
}: Omit<ComponentProps<'section'>, 'title'> & {
  readonly title: string;
  readonly icon?: ReactNode;
  readonly headerAction?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section {...props} aria-label={title} className={cn('space-y-2.5 scroll-mt-6', className)}>
      <div className="flex min-h-7 items-center justify-between gap-4 px-1">
        <h3 className="flex min-h-7 items-center gap-2 text-sm font-semibold text-foreground">
          {icon}
          {title}
        </h3>
        {headerAction === undefined ? null : <div className="flex items-center">{headerAction}</div>}
      </div>
      <SettingsGroup>{children}</SettingsGroup>
    </section>
  );
}

export function SettingsRow({
  title,
  description,
  status,
  control,
  leading,
  children,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'title'> & {
  readonly title: ReactNode;
  /** A mark on the left of the row: the service's logo. */
  readonly leading?: ReactNode;
  readonly description?: ReactNode;
  readonly status?: ReactNode;
  readonly control?: ReactNode;
  readonly children?: ReactNode;
}) {
  const text = (
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex min-h-5 items-center gap-1.5">
        <h4 className="text-[13px] font-medium text-foreground">{title}</h4>
        {status}
      </div>
      {description === undefined ? null : (
        <p className="max-w-2xl text-pretty text-xs leading-normal text-muted-foreground">{description}</p>
      )}
    </div>
  );
  return (
    <div
      data-slot="settings-row"
      {...props}
      className={cn('@container/settings-row rounded-xl px-4', children === undefined ? 'py-3' : 'pt-3 pb-3', className)}
    >
      <div className="flex flex-col gap-3 @min-[32rem]/settings-row:grid @min-[32rem]/settings-row:grid-cols-[minmax(0,1fr)_auto] @min-[32rem]/settings-row:items-center @min-[32rem]/settings-row:gap-8">
        {leading === undefined ? (
          text
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {leading}
            {text}
          </div>
        )}
        {control === undefined ? null : (
          <div className="flex w-full min-w-0 shrink-0 items-center gap-2 @min-[32rem]/settings-row:w-auto @min-[32rem]/settings-row:justify-end">
            {control}
          </div>
        )}
      </div>
      {children === undefined ? null : <div className="mt-3">{children}</div>}
    </div>
  );
}
