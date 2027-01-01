import { useTranslation } from 'react-i18next';
import { PlusIcon } from '@heroicons/react/24/outline';
import type { Role } from '../../api/AuthProvider';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Field';
import { frame } from '../../ui/Panel';
import { RoleSelect } from './RoleSelect';

export interface GroupRole {
  group: string;
  role: Role;
}

/** Which groups of the company get in, and with which role. */
export function GroupRoles({ roles, onChange }: { roles: GroupRole[]; onChange: (roles: GroupRole[]) => void }) {
  const { t } = useTranslation();
  const change = (at: number, next: Partial<GroupRole>) => onChange(roles.map((entry, i) => (i === at ? { ...entry, ...next } : entry)));
  return (
    <section aria-label={t('groups.title')} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-[32rem]">
          <h3 className="font-medium">{t('groups.title')}</h3>
          <p className="mt-0.5 text-ink-2">{t('groups.intro')}</p>
        </div>
        <Button icon={<PlusIcon className="size-4" />} onClick={() => onChange([...roles, { group: '', role: 'viewer' }])}>
          {t('groups.add')}
        </Button>
      </div>
      <ul className={frame}>
        {roles.length === 0 && <li className="px-4 py-3 text-ink-3">{t('groups.none')}</li>}
        {roles.map(({ group, role }, i) => (
          // Rows have no other identity while somebody types
          <li key={i} className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 last:border-b-0">
            <Input aria-label={t('groups.name', { number: i + 1 })} placeholder={t('groups.placeholder')} dir="auto" autoComplete="off" spellCheck={false} maxLength={300} value={group} onChange={(e) => change(i, { group: e.target.value })} className="w-auto min-w-40 flex-1" />
            <RoleSelect aria-label={t('groups.roleOf', { name: group || i + 1 })} role={role} onChange={(next) => change(i, { role: next })} />
            <Button variant="danger-quiet" aria-label={t('groups.removeOf', { name: group || i + 1 })} onClick={() => onChange(roles.filter((_, other) => other !== i))}>
              {t('people.remove')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
