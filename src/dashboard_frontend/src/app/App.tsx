import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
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
const SpecsPage = lazy(() => import('../modules/pages/SpecsPage').then((m) => ({ default: m.SpecsPage })));
const TasksPage = lazy(() => import('../modules/pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const LogsPage = lazy(() => import('../modules/pages/LogsPage').then((m) => ({ default: m.LogsPage })));
const SteeringPage = lazy(() => import('../modules/pages/SteeringPage').then((m) => ({ default: m.SteeringPage })));
const ComponentsPage = import.meta.env.DEV ? lazy(() => import('../pages/dev/ComponentsPage')) : null;

/** Remounts per review, so comments and view state never leak from one document to the next. */
function ReviewRoute() {
  const { id = '' } = useParams();
  return <ReviewPage key={id} id={id} />;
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
        <Route path="/specs/*" element={<Page wide><SpecsPage /></Page>} />
        <Route path="/tasks" element={<Page wide><TasksPage /></Page>} />
        <Route path="/logs" element={<Page wide><LogsPage /></Page>} />
        <Route path="/steering" element={<Page wide><SteeringPage /></Page>} />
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
