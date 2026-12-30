import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { ApiProvider } from '../api/ApiProvider';
import { ProjectProvider, useProjects, type Project as ProjectEntry } from '../api/ProjectProvider';
import { useWsEvent, WebSocketProvider } from '../api/WebSocketProvider';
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
const AutomationPage = lazy(() => import('../pages/automation/AutomationPage'));
const LogsPage = lazy(() => import('../pages/logs/LogsPage'));
const SteeringPage = lazy(() => import('../pages/steering/SteeringPage'));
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
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/specs" element={<SpecsPage />} />
        <Route path="/specs/:name/:tab?" element={<SpecPage />} />
        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/logs" element={<LogsPage />} />
        <Route path="/steering/:doc?" element={<SteeringPage />} />
        <Route path="/automation" element={<AutomationPage />} />
        <Route path="/settings/:section?" element={<SettingsPage />} />
        {ComponentsPage && <Route path="/dev/components" element={<ComponentsPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

/** A page that fails leaves the navigation and the project switcher in place. */
function PageBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
}

function LiveProjects() {
  const { receiveProjects } = useProjects();
  useWsEvent<{ projects: ProjectEntry[] }>('projects-update', ({ projects }) => receiveProjects(projects));
  return null;
}

function Project() {
  const { currentProject, loading } = useProjects();
  if (!currentProject) return loading ? null : <NoProjects />;
  const { projectId } = currentProject;
  return (
    <WebSocketProvider projectId={projectId}>
      <LiveProjects />
      <ApiProvider key={projectId} projectId={projectId}>
        <NotificationProvider>
          <Shell>
            <PageBoundary>
              <Pages />
            </PageBoundary>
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
