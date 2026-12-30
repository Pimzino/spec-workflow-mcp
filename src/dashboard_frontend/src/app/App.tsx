import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom';
import { ApiProvider } from '../api/ApiProvider';
import { ProjectProvider, useProjects } from '../api/ProjectProvider';
import { WebSocketProvider } from '../api/WebSocketProvider';
import { NotificationProvider } from '../notifications/NotificationProvider';
import { OverviewPage } from '../pages/overview/OverviewPage';
import { SkeletonRows } from '../ui/states';
import { ErrorBoundary } from './ErrorBoundary';
import { NoProjects } from './NoProjects';
import { Page } from './Page';
import { Shell } from './Shell';
import { ThemeProvider } from './ThemeProvider';

const ReviewsPage = lazy(() => import('../pages/reviews/ReviewsPage'));
const ReviewPage = lazy(() => import('../pages/review/ReviewPage'));
const SettingsPage = lazy(() => import('../pages/settings/SettingsPage'));
const ProjectsPage = lazy(() => import('../pages/projects/ProjectsPage'));
const SpecsPage = lazy(() => import('../pages/specs/SpecsPage'));
const SpecPage = lazy(() => import('../pages/specs/SpecPage'));
const TasksPage = lazy(() => import('../pages/tasks/TasksPage'));
const ActivityPage = lazy(() => import('../pages/activity/ActivityPage'));
const SpecTasksPage = lazy(() => import('../modules/pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const AutomationPage = lazy(() => import('../modules/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const LogsPage = lazy(() => import('../modules/pages/LogsPage').then((m) => ({ default: m.LogsPage })));
const SteeringPage = lazy(() => import('../modules/pages/SteeringPage').then((m) => ({ default: m.SteeringPage })));
const ComponentsPage = import.meta.env.DEV ? lazy(() => import('../pages/dev/ComponentsPage')) : null;

/** Remounts per review, so comments and view state never leak from one document to the next. */
function ReviewRoute() {
  const { id = '' } = useParams();
  return <ReviewPage key={id} id={id} />;
}

/** One spec still opens in the old task page. All tasks together have the new table. */
function TasksRoute() {
  const [params] = useSearchParams();
  return params.has('spec') ? <Page><SpecTasksPage /></Page> : <TasksPage />;
}

function Pages() {
  return (
    <Suspense
      fallback={
        <Page>
          <SkeletonRows />
        </Page>
      }
    >
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/reviews" element={<ReviewsPage />} />
        <Route path="/reviews/:id" element={<ReviewRoute />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/specs" element={<SpecsPage />} />
        <Route path="/specs/:name/:tab?" element={<SpecPage />} />
        <Route path="/tasks" element={<TasksRoute />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/logs" element={<Page><LogsPage /></Page>} />
        <Route path="/steering" element={<Page><SteeringPage /></Page>} />
        <Route path="/automation" element={<Page><AutomationPage /></Page>} />
        <Route path="/settings" element={<SettingsPage />} />
        {ComponentsPage && <Route path="/dev/components" element={<ComponentsPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

function Project() {
  const { currentProject, loading } = useProjects();
  if (!currentProject) return loading ? null : <NoProjects />;
  const { projectId } = currentProject;
  return (
    <WebSocketProvider projectId={projectId}>
      <ApiProvider key={projectId} projectId={projectId}>
        <NotificationProvider>
          <Shell>
            <Pages />
          </Shell>
        </NotificationProvider>
      </ApiProvider>
    </WebSocketProvider>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <ProjectProvider>
          <Project />
        </ProjectProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
