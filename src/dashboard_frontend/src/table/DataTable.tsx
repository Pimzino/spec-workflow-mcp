import { Fragment, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDownIcon, ChevronUpIcon } from '@heroicons/react/16/solid';
import { cn } from '../lib/cn';
import { Checkbox } from '../ui/Field';
import type { Column } from './useTable';

export interface Selection {
  ids: ReadonlySet<string>;
  change: (ids: ReadonlySet<string>) => void;
  /** Accessible name of the checkbox in a row. */
  label: (id: string) => string;
}

interface Props<T> {
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowId: (row: T) => string;
  /** Opens on click and Enter. The first column should hold a link to the same place. */
  rowHref?: (row: T) => string;
  onOpen?: (row: T) => void;
  rowMenu?: (row: T) => ReactNode;
  selection?: Selection;
  /** The row whose details are open. */
  activeId?: string | null;
  /** Rows with the same answer follow a heading. The rows must already be in order. */
  groupOf?: (row: T) => string | undefined;
  sort?: string;
  onSort?: (id: string) => void;
  compact?: boolean;
  /** The header stays in view while the page scrolls. Off for short tables inside a page. */
  sticky?: boolean;
  empty?: ReactNode;
  footer?: ReactNode;
  testId?: (row: T) => string;
}

/** Columns leave before a table gets wider than its frame. */
const visibility = <T,>({ phone, room }: Column<T>) =>
  cn(
    !phone && 'max-md:hidden',
    room === 'widest' && '@max-[80rem]:hidden',
    room === 'wide' && '@max-[65rem]:hidden',
    room === 'medium' && '@max-[50rem]:hidden',
    room === 'short' && '@max-[50rem]:hidden @min-[80rem]:hidden',
  );

const links = (body: Element) => [...body.querySelectorAll<HTMLElement>('[data-row-link]')];

/** Arrow keys and j/k move between rows, x or Space selects, Enter opens. */
function moveInRows(e: KeyboardEvent<HTMLTableSectionElement>) {
  const target = e.target as HTMLElement;
  if (!target.matches('[data-row-link]') || e.ctrlKey || e.metaKey || e.altKey) return;
  const all = links(e.currentTarget);
  const at = all.indexOf(target);
  const next = { ArrowDown: at + 1, j: at + 1, ArrowUp: at - 1, k: at - 1, Home: 0, End: all.length - 1 }[e.key];
  if (next !== undefined) all[Math.max(0, Math.min(all.length - 1, next))]?.focus();
  else if (e.key === 'x' || e.key === ' ') target.closest('tr')?.querySelector<HTMLElement>('input[type=checkbox]')?.click();
  else return;
  e.preventDefault();
}

export function DataTable<T>(props: Props<T>) {
  const { label, columns, rows, rowId, rowHref, onOpen, rowMenu, selection, activeId, groupOf, sort = '', onSort, compact, sticky, empty, footer, testId } = props;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const ids = rows.map(rowId);
  const picked = ids.filter((id) => selection?.ids.has(id)).length;
  const sortId = sort.replace(/^-/, '');

  const open = (e: MouseEvent, row: T) => {
    // Links, buttons and text selection keep their own behaviour
    if ((e.target as Element).closest('a, button, input, label, [popover]') || !getSelection()?.isCollapsed) return;
    if (rowHref) navigate(rowHref(row));
    else onOpen?.(row);
  };
  const toggle = (id: string) => {
    if (!selection) return;
    const next = new Set(selection.ids);
    if (!next.delete(id)) next.add(id);
    selection.change(next);
  };
  const cellPad = 'px-3 first:ps-4 last:pe-4';

  return (
    <div className="@container overflow-clip rounded-panel border border-line bg-paper">
      <table className="w-full border-separate border-spacing-0 text-start">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className={cn('[&>th]:border-b [&>th]:border-line [&>th]:bg-paper', sticky && '[&>th]:sticky [&>th]:top-0 [&>th]:z-10')}>
            {selection && (
              <th scope="col" className="w-9 ps-4 max-md:hidden">
                <Checkbox
                  aria-label={t('table.selectAll')}
                  className="block"
                  checked={rows.length > 0 && picked === rows.length}
                  indeterminate={picked > 0 && picked < rows.length}
                  onChange={(e) => selection.change(new Set(e.target.checked ? ids : []))}
                />
              </th>
            )}
            {columns.map((column) => {
              const direction = column.id === sortId ? (sort.startsWith('-') ? 'descending' : 'ascending') : undefined;
              const Arrow = direction === 'descending' ? ChevronDownIcon : ChevronUpIcon;
              return (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={direction}
                  className={cn('h-8 text-start text-xs font-medium whitespace-nowrap text-ink-3 max-md:py-1.5 max-md:whitespace-normal', cellPad, column.align === 'end' && 'text-end', visibility(column))}
                >
                  {column.sort && onSort ? (
                    <button type="button" onClick={() => onSort(column.id)} className={cn('group/sort inline-flex items-center align-middle gap-0.5 hover:text-ink', direction && 'text-ink', column.align === 'end' && 'flex-row-reverse')}>
                      {column.header}
                      <Arrow className={cn('size-3.5', !direction && 'opacity-0 group-hover/sort:opacity-60')} aria-hidden />
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
            {rowMenu && (
              <th scope="col" className="w-10 max-md:hidden">
                <span className="sr-only">{t('table.actions')}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody onKeyDown={moveInRows}>
          {rows.map((row, i) => {
            const id = rowId(row);
            const group = groupOf?.(row);
            const before = rows[i - 1];
            const startsGroup = group !== undefined && (before === undefined || groupOf?.(before) !== group);
            const chosen = selection?.ids.has(id);
            return (
              <Fragment key={id}>
              {startsGroup && (
                <tr>
                  <th scope="rowgroup" colSpan={columns.length + 2} className="h-8 border-b border-line bg-canvas px-4 text-start text-xs font-medium text-ink-2">
                    {group}
                  </th>
                </tr>
              )}
              <tr
                data-testid={testId?.(row)}
                aria-selected={selection ? chosen : undefined}
                onClick={(e) => open(e, row)}
                className={cn(
                  '[&>td]:border-b [&>td]:border-line last:[&>td]:border-b-0 has-[[data-row-link]:focus-visible]:bg-hover',
                  (rowHref || onOpen) && 'cursor-pointer hover:bg-hover',
                  (chosen || id === activeId) && 'bg-hover',
                )}
              >
                {selection && (
                  <td className="ps-4 max-md:hidden">
                    <Checkbox aria-label={selection.label(id)} className="block" checked={chosen} onChange={() => toggle(id)} />
                  </td>
                )}
                {columns.map((column) => (
                  <td
                    key={column.id}
                    dir={column.className === FILL ? 'auto' : undefined}
                    className={cn('max-md:h-12', compact ? 'h-8' : 'h-10', cellPad, column.align === 'end' && 'text-end', visibility(column), column.className)}
                  >
                    {column.cell(row)}
                  </td>
                ))}
                {rowMenu && <td className="pe-2 text-end max-md:hidden">{rowMenu(row)}</td>}
              </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && empty}
      {footer}
    </div>
  );
}

/** For the column that takes the free space. Long names are cut, the full name is in the tooltip. A phone has no tooltip, so names wrap there. */
export const FILL = 'w-full max-w-0 min-w-40 truncate max-md:py-2 max-md:break-words max-md:whitespace-normal rtl:text-right';
