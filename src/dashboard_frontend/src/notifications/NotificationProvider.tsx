import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../api/ApiProvider';
import { RATE_LIMIT_EVENT } from '../api/client';
import type { TaskStatusEvent } from '../api/types';
import { useWsEvent } from '../api/WebSocketProvider';
import { isOwnChange } from '../lib/ownChanges';
import { useStoredState } from '../lib/useStoredState';
import { readInbox, takeNew, taskEvents, writeInbox, type InboxItem } from './inbox-items';
import { playChime } from './sound';
import { Toaster, type ToastData } from './Toaster';

interface NotificationValue {
  inbox: InboxItem[];
  markAllRead: () => void;
  toast: (toast: Omit<ToastData, 'id'>) => void;
  soundOn: boolean;
  setSoundOn: (on: boolean) => void;
  volume: number;
  setVolume: (volume: number) => void;
  /** Kept for the pages that are not rebuilt yet. */
  showNotification: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const NotificationContext = createContext<NotificationValue | undefined>(undefined);
let nextToastId = 0;

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { projectId, loaded, approvals, specs } = useApi();
  const [toasts, setToasts] = useState<ToastData[]>([]);
  const [inbox, setInbox] = useState<InboxItem[]>(readInbox);
  const [soundOn, setSoundOn] = useStoredState('notification-sound-enabled', true);
  const [volume, setVolume] = useStoredState('notification-volume', 0.7);

  const toast = useCallback((data: Omit<ToastData, 'id'>) => {
    // Somebody who tries again sees the same error once
    const isRepeated = (item: ToastData) => data.tone === 'error' && item.message === data.message && item.detail === data.detail;
    setToasts((prev) => [...prev.filter((item) => !isRepeated(item)).slice(-2), { ...data, id: ++nextToastId }]);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((prev) => prev.filter((item) => item.id !== id)), []);

  const changeInbox = useCallback((change: (items: InboxItem[]) => InboxItem[]) => {
    setInbox((prev) => {
      const next = change(prev).slice(0, 100);
      writeInbox(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const onLimit = (event: Event) =>
      setToasts((prev) =>
        prev.some((item) => item.key === 'rate-limit')
          ? prev
          : [...prev.slice(-2), { id: ++nextToastId, key: 'rate-limit', tone: 'info', message: t('notify.rateLimit', { seconds: (event as CustomEvent<number>).detail }) }],
      );
    addEventListener(RATE_LIMIT_EVENT, onLimit);
    return () => removeEventListener(RATE_LIMIT_EVENT, onLimit);
  }, [t]);

  /** Files events in the inbox. Events that happen while the page is open also show a toast. */
  const receive = useCallback(
    (items: InboxItem[], live: boolean) => {
      const fresh = takeNew(items);
      if (!fresh.length) return;
      changeInbox((prev) => [...fresh, ...prev]);
      if (!live) return;
      for (const item of fresh) {
        const needsYou = item.text === 'review';
        toast({
          message: t(`notify.${item.text}`, item.params),
          tone: needsYou ? 'attention' : item.text === 'taskStarted' ? 'info' : 'success',
          href: item.href,
          linkText: t(needsYou ? 'notify.openReview' : 'notify.openTasks'),
        });
      }
      if (soundOn) void playChime(volume);
    },
    [changeInbox, toast, t, soundOn, volume],
  );

  // Reviews that were already waiting when the page opened go to the inbox without a toast.
  const live = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    const pending = approvals.filter((a) => a.status === 'pending');
    receive(
      pending.map((a) => ({
        key: `review:${projectId}:${a.id}`,
        projectId,
        text: 'review',
        params: { title: a.title },
        href: `/reviews/${encodeURIComponent(a.id)}`,
        at: a.createdAt ?? new Date().toISOString(),
        read: false,
      })),
      live.current,
    );
    live.current = true;
  }, [loaded, approvals, projectId, receive]);

  // The first counts we see are the baseline. Only later changes are news.
  const tasks = useRef(new Map<string, { completed: number; total: number; inProgress: string | null }>());
  useEffect(() => {
    for (const spec of specs) {
      if (!tasks.current.has(spec.name)) {
        const { completed = 0, total = 0 } = spec.taskProgress ?? {};
        tasks.current.set(spec.name, { completed, total, inProgress: null });
      }
    }
  }, [specs]);
  useWsEvent<TaskStatusEvent>('task-status-update', (event) => {
    const spec = specs.find((s) => s.name === event.specName);
    const before = tasks.current.get(event.specName);
    const after = { ...event.summary, inProgress: event.inProgress };
    tasks.current.set(event.specName, after);
    if (!spec || !before || isOwnChange(projectId, event.specName)) return;
    const taskTitle = event.taskList.find((task) => task.id === event.inProgress)?.description;
    receive(
      taskEvents({
        projectId,
        spec: spec.name,
        specTitle: spec.displayName,
        before,
        after: { ...after, taskTitle },
        now: new Date().toISOString(),
      }),
      true,
    );
  });

  const value = useMemo<NotificationValue>(
    () => ({
      inbox: inbox.filter((item) => item.projectId === projectId),
      markAllRead: () => changeInbox((prev) => prev.map((i) => (i.projectId === projectId ? { ...i, read: true } : i))),
      toast,
      soundOn,
      setSoundOn,
      volume,
      setVolume,
      showNotification: (message, type = 'info') =>
        toast({ message, tone: type === 'warning' ? 'error' : type }),
    }),
    [inbox, projectId, changeInbox, toast, soundOn, setSoundOn, volume, setVolume],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <Toaster toasts={toasts} onDismiss={dismiss} />
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used within NotificationProvider');
  return ctx;
}
