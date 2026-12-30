import { Link, type LinkProps } from 'react-router-dom';
import { cn } from '../lib/cn';

export function RowLink({ className, ...rest }: LinkProps) {
  return <Link data-row-link {...rest} className={cn('font-medium text-ink hover:underline', className)} />;
}
