import { useTranslation } from 'react-i18next';
import { PlusIcon } from '@heroicons/react/24/outline';
import type { Role } from '../../api/AuthProvider';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Field';
import { frame } from '../../ui/Panel';
import { RoleSelect } from './RoleSelect';

export interface GroupRole {
  group: string;
  role: Role;
  /** What a group with a fixed ID is called, and where it is. Without this, people write the name themselves. */
  name?: string;
  path?: string;
}

interface GroupRolesProps {
  roles: GroupRole[];
  onChange: (roles: GroupRole[]) => void;
  /** Asks for a group. Without this, an empty line is added. */
  onAdd?: () => void;
  intro: string;
  none: string;
  column: string;
}

/** Which groups of the company get in, and with which role. */
export function GroupRoles({ roles, onChange, onAdd = () => onChange([...roles, { group: '', role: 'viewer' }]), intro, none, column }: GroupRolesProps) {
  const { t } = useTranslation();
  const change = (at: number, next: Partial<GroupRole>) => onChange(roles.map((entry, i) => (i === at ? { ...entry, ...next } : entry)));
  return (
    <section aria-label={t('company.titleRoles')} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-[32rem] text-ink-2">{intro}</p>
        <Button icon={<PlusIcon className="size-4" />} onClick={onAdd}>
          {t('groups.add')}
        </Button>
      </div>
      <div className={cn(frame, 'grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_auto_auto]')}>
        {roles.length === 0 ? (
          <p className="col-span-full px-4 py-3 text-ink-3">{none}</p>
        ) : (
          <div aria-hidden className="col-span-full grid grid-cols-subgrid gap-x-2 border-b border-line px-4 py-2 text-xs text-ink-2 max-md:hidden">
            <span>{column}</span>
            <span>{t('people.role')}</span>
          </div>
        )}
        <ul className="col-span-full grid grid-cols-subgrid">
          {roles.map(({ group, role, name, path }, i) => (
            // Rows have no other identity while somebody types
            <li key={i} className="col-span-full grid grid-cols-subgrid items-center gap-2 border-b border-line px-4 py-2.5 last:border-b-0">
              {name ? (
                <div className="min-w-0 wrap-anywhere max-md:col-span-full">
                  <bdi className="block font-medium">{name}</bdi>
                  <bdi className="block text-xs text-ink-3">{path}</bdi>
                </div>
              ) : (
                <Input aria-label={t('groups.name', { number: i + 1 })} placeholder={t('groups.placeholder')} dir="auto" autoComplete="off" spellCheck={false} maxLength={300} value={group} onChange={(e) => change(i, { group: e.target.value })} className="max-md:col-span-full" />
              )}
              <RoleSelect aria-label={t('groups.roleOf', { name: name ?? (group || i + 1) })} role={role} onChange={(next) => change(i, { role: next })} className="min-w-28 [&>select]:w-full" />
              <Button variant="danger-quiet" aria-label={t('groups.removeOf', { name: name ?? (group || i + 1) })} onClick={() => onChange(roles.filter((_, other) => other !== i))}>
                {t('people.remove')}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
