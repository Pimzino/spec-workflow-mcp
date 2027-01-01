import { lazy, Suspense, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { ApiProvider } from '../api/ApiProvider';
import { AuthProvider } from '../api/AuthProvider';
import { ProjectProvider, useProjects, type Project as ProjectEntry } from '../api/ProjectProvider';
import { useWsEvent, WebSocketProvider } from '../api/WebSocketProvider';
import { NotificationProvider } from '../notifications/NotificationProvider';
import { LoginGate } from '../pages/login/LoginPages';
import { OverviewPage } from '../pages/overview/OverviewPage';
import { Mark } from '../ui/Mark';
import { SkeletonRows } from '../ui/states';
import { ErrorBoundary } from './ErrorBoundary';
import { NoProjects } from './NoProjects';
import { Page } from './Page';
import { PublicWarning } from './PublicWarning';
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
const ConnectPage = lazy(() => import('../pages/connect/ConnectPage'));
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
        <Route path="/connect/:tool?" element={<ConnectPage />} />
        <Route path="/settings/:section?/:item?" element={<SettingsPage />} />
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

/** The setup is needed most before there is a project. */
function WithoutProject() {
  return (
    <Suspense>
      <PublicWarning />
      <Routes>
        <Route
          path="/connect/:tool?"
          element={
            <main>
              <Link to="/" className="mx-4 mt-4 inline-flex items-center gap-2 font-semibold sm:mx-6">
                <Mark className="size-5" />
                Spec Workflow
              </Link>
              <ConnectPage />
            </main>
          }
        />
        <Route path="*" element={<NoProjects />} />
      </Routes>
    </Suspense>
  );
}

function Project() {
  const { currentProject, loading } = useProjects();
  if (!currentProject) return loading ? null : <WithoutProject />;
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
        <AuthProvider>
          <LoginGate>
            <ProjectProvider>
              <Project />
            </ProjectProvider>
          </LoginGate>
        </AuthProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
