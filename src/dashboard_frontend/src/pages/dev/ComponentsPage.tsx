import { useState, type ReactNode } from 'react';
import { EllipsisHorizontalIcon, PlusIcon } from '@heroicons/react/24/outline';
import { Page, PageHeader } from '../../app/Page';
import { Toast } from '../../notifications/Toaster';
import { Button } from '../../ui/Button';
import { Combobox } from '../../ui/Combobox';
import { CopyButton } from '../../ui/CopyButton';
import { Dialog, Drawer } from '../../ui/Dialog';
import { Checkbox, Field, Input, SearchInput, Select, Switch, Textarea } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Kbd } from '../../ui/Kbd';
import { frame } from '../../ui/Panel';
import { Menu } from '../../ui/Menu';
import { PhaseDots } from '../../ui/PhaseTrack';
import { Popover } from '../../ui/Popover';
import { Progress } from '../../ui/Progress';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { Badge, STATUS_DOT, StatusBadge, type Status } from '../../ui/StatusBadge';
import { SegmentedControl, Tabs } from '../../ui/Tabs';

/* Development only. Sample text is not translated because it never ships. */
function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-ink-3">{name}</h2>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </section>
  );
}

export default function ComponentsPage() {
  const [tab, setTab] = useState<'one' | 'two'>('one');
  const [spec, setSpec] = useState<string | null>('checkout');
  const [open, setOpen] = useState<'dialog' | 'drawer' | null>(null);
  const items = [
    { id: 'one' as const, label: 'Requirements' },
    { id: 'two' as const, label: 'Design' },
  ];
  return (
    <Page>
      <PageHeader title="Components" />
      <Part name="Button">
        <Button variant="primary">Approve</Button>
        <Button icon={<PlusIcon className="size-4" />}>Request changes</Button>
        <Button variant="ghost">Cancel</Button>
        <Button variant="danger">Delete</Button>
        <Button variant="danger-quiet">Reject</Button>
        <Button variant="primary" loading>Saving</Button>
        <Button disabled>Disabled</Button>
        <Button size="sm">Small</Button>
        <CopyButton text="hello" label="Copy prompt" />
        <IconButton label="Add" shortcut="a"><PlusIcon /></IconButton>
      </Part>
      <Part name="Fields">
        <div className="grid w-full gap-4 sm:grid-cols-2">
          <Field label="Name" hint="Shown in the list.">{(p) => <Input {...p} />}</Field>
          <Field label="Days" error="Enter a number above 0.">{(p) => <Input {...p} defaultValue="0" />}</Field>
          <SearchInput aria-label="Search" placeholder="Search" />
          <Combobox label="Spec" value={spec} onChange={setSpec} emptyText="No match." options={[{ value: 'checkout', label: 'Checkout redesign', hint: '2 of 6' }, { value: 'gift', label: 'Gift cards' }]} />
          <Textarea aria-label="Comment" placeholder="What should change?" />
        </div>
        <Select aria-label="Sort"><option>Newest first</option><option>Oldest first</option></Select>
        <Checkbox aria-label="One" defaultChecked />
        <Checkbox aria-label="Some" indeterminate />
        <Switch aria-label="Sound" defaultChecked />
        <Switch aria-label="Off" />
      </Part>
      <Part name="Overlays">
        <Menu label="Task" trigger={(p) => <IconButton {...p} label="More"><EllipsisHorizontalIcon /></IconButton>} items={[{ id: 'a', label: 'Archive', onSelect: () => undefined }, { id: 'd', label: 'Delete', danger: true, onSelect: () => undefined }]} />
        <Popover label="Note" className="p-4" trigger={(p) => <Button {...p}>Popover</Button>}>Any content</Popover>
        <Button onClick={() => setOpen('dialog')}>Dialog</Button>
        <Button onClick={() => setOpen('drawer')}>Drawer</Button>
        <Dialog open={open === 'dialog'} onClose={() => setOpen(null)} title="Reject this document?" footer={<Button onClick={() => setOpen(null)}>Close</Button>}>Text</Dialog>
        <Drawer open={open === 'drawer'} onClose={() => setOpen(null)} title="Comments">Text</Drawer>
        <Toast toast={{ id: 1, tone: 'error', message: 'Your decision was not saved', detail: 'HTTP 500' }} onDismiss={() => undefined} />
      </Part>
      <Part name="Status">
        {(Object.keys(STATUS_DOT) as Status[]).map((s) => <StatusBadge key={s} status={s} />)}
        <Badge>12</Badge>
        <Kbd>g</Kbd>
        <Progress label="Tasks" value={2} max={6} className="w-40" />
      </Part>
      <Part name="Navigation">
        <Tabs idBase="demo" label="Documents" items={items} value={tab} onChange={setTab} className="w-full" />
        <SegmentedControl label="View" items={items} value={tab} onChange={setTab} />
      </Part>
      <div className={`${frame} mb-10 space-y-4 p-4`}>
        <PhaseDots steps={[{ id: 'requirements', status: 'approved' }, { id: 'design', status: 'changes-requested' }, { id: 'tasks', status: 'in-review' }, { id: 'build', status: 'in-progress', progress: { completed: 2, total: 6 } }]} />
        <PhaseDots steps={[{ id: 'requirements', status: 'written' }, { id: 'design', status: 'draft' }, { id: 'tasks', status: 'missing' }, { id: 'build', status: 'completed', progress: { completed: 6, total: 6 } }]} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <EmptyState title="No specs yet" command="Create a spec for: a contact form">Tell your agent what to build.</EmptyState>
        <ErrorState title="This page could not load" detail="HTTP 500" onRetry={() => undefined} />
        <SkeletonRows rows={2} />
      </div>
    </Page>
  );
}
