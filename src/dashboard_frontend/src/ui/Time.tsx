import { useTime } from '../lib/time';
import { cn } from '../lib/cn';

export function Time({ at, absolute, className }: { at: string; absolute?: boolean; className?: string }) {
  const time = useTime();
  return (
    <time dateTime={at} title={time.absolute(at)} className={cn('whitespace-nowrap', className)}>
      {absolute ? time.absolute(at) : time.relative(at)}
    </time>
  );
}
