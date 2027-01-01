import { useTranslation } from 'react-i18next';
import { ROLES, type Role } from '../../api/AuthProvider';
import { Select } from '../../ui/Field';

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
