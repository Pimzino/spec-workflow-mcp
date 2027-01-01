import { useTranslation } from 'react-i18next';
import { ROLES, type Role } from '../../api/AuthProvider';
import { cn } from '../../lib/cn';
import { Select } from '../../ui/Field';
import { Facts, frame } from '../../ui/Panel';

export function WhatRolesDo() {
  const { t } = useTranslation();
  return (
    <section className={cn(frame, 'px-4 py-3')}>
      <h3 className="mb-2 font-medium">{t('people.rolesTitle')}</h3>
      <Facts items={ROLES.map((role) => ({ label: t(`people.roles.${role}.name`), value: t(`people.roles.${role}.what`) }))} />
    </section>
  );
}

export function RoleSelect({ role, onChange, ...rest }: { role: Role | 'none'; onChange: (role: Role) => void; id?: string; 'aria-label'?: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <Select {...rest} value={role} onChange={(e) => onChange(ROLES.find((id) => id === e.target.value)!)}>
      {role === 'none' && (
        <option value="none" disabled>
          {t('people.chooseRole')}
        </option>
      )}
      {ROLES.toReversed().map((id) => (
        <option key={id} value={id}>
          {t(`people.roles.${id}.name`)}
        </option>
      ))}
    </Select>
  );
}
