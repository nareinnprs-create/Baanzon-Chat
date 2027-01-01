import { createBrowserRouter, Navigate, Outlet } from 'react-router-dom';
import {
  Login,
  VerifyEmail,
  Registration,
  ResetPassword,
  ApiErrorWatcher,
  TwoFactorScreen,
  RequestPasswordReset,
} from '~/components/Auth';
import { MarketplaceProvider } from '~/components/Agents/MarketplaceContext';
import AgentMarketplace from '~/components/Agents/Marketplace';
import { OAuthSuccess, OAuthError } from '~/components/OAuth';
import { AuthContextProvider } from '~/hooks/AuthContext';
import RouteErrorBoundary from './RouteErrorBoundary';
import StartupLayout from './Layouts/Startup';
import LoginLayout from './Layouts/Login';
import dashboardRoutes from './Dashboard';
import WithRum from '~/lib/rum/WithRum';
import ShareRoute from './ShareRoute';
import ChatRoute from './ChatRoute';
import Search from './Search';
import Root from './Root';

const AuthLayout = () => (
  <AuthContextProvider>
    <WithRum>
      <Outlet />
    </WithRum>
    <ApiErrorWatcher />
  </AuthContextProvider>
);

const loadInlinePromptsView = () =>
  import('~/components/Prompts/layouts/InlinePromptsView').then((m) => ({
    Component: m.default,
  }));

const loadSkillsView = () =>
  import('~/components/Skills/layouts/SkillsView').then((m) => ({
    Component: m.default,
  }));

const loadInsightsView = () =>
  import('~/components/Insights').then((m) => ({
    Component: m.default,
  }));

const loadDataLabRoute = () =>
  import('./DataLabRoute').then((m) => ({
    Component: m.default,
  }));

const loadDeepResearchRoute = () =>
  import('./DeepResearchRoute').then((m) => ({
    Component: m.default,
  }));

const loadCanvasRoute = () =>
  import('./CanvasRoute').then((m) => ({
    Component: m.default,
  }));

const loadArtifactsRoute = () =>
  import('./ArtifactsRoute').then((m) => ({
    Component: m.default,
  }));

const loadVoiceRoute = () =>
  import('./VoiceRoute').then((m) => ({
    Component: m.default,
  }));

const loadPricingView = () =>
  import('~/components/Pricing').then((m) => ({
    Component: m.PricingView,
  }));

const loadLuckyDraw = () =>
  import('~/components/LuckyDraw').then((m) => ({ Component: m.default }));

const loadPublicLanding = () =>
  import('~/components/Marketing/PublicLanding').then((m) => ({ Component: m.default }));

const loadPublicPricing = () =>
  import('~/components/Marketing/PublicPricing').then((m) => ({ Component: m.default }));
const loadPublicDrawRules = () =>
  import('~/components/Marketing/PublicDrawRules').then((m) => ({ Component: m.default }));

const loadPublicHelp = () =>
  import('~/components/Marketing/PublicHelp').then((m) => ({ Component: m.default }));
const loadPublicApiDocs = () =>
  import('~/components/Marketing/PublicApiDocs').then((m) => ({ Component: m.default }));
const loadPublicStatus = () =>
  import('~/components/Marketing/PublicStatus').then((m) => ({ Component: m.default }));
const loadPublicChangelog = () =>
  import('~/components/Marketing/PublicChangelog').then((m) => ({ Component: m.default }));
const loadPublicTrustCenter = () =>
  import('~/components/Marketing/PublicTrustPages').then((m) => ({
    Component: m.PublicTrustCenter,
  }));
const loadPublicDpa = () =>
  import('~/components/Marketing/PublicTrustPages').then((m) => ({ Component: m.PublicDpa }));
const loadPublicSubprocessors = () =>
  import('~/components/Marketing/PublicTrustPages').then((m) => ({
    Component: m.PublicSubprocessors,
  }));
const loadPublicSla = () =>
  import('~/components/Marketing/PublicTrustPages').then((m) => ({ Component: m.PublicSla }));
const loadPublicSupport = () =>
  import('~/components/Marketing/PublicTrustPages').then((m) => ({ Component: m.PublicSupport }));
const loadOnboardingCenter = () =>
  import('~/components/Onboarding/OnboardingCenter').then((m) => ({ Component: m.default }));
const loadAdminConsole = () =>
  import('~/components/Admin/AdminConsole').then((m) => ({ Component: m.default }));
const loadShareTargetRoute = () =>
  import('~/components/Offline/ShareTargetRoute').then((m) => ({ Component: m.default }));
const loadNotificationsRoute = () =>
  import('~/components/Notifications/NotificationsPage').then((m) => ({ Component: m.default }));
const loadFeatureFlagsRoute = () =>
  import('~/components/Flags/FeatureFlagsManagement').then((m) => ({ Component: m.default }));

const loadUiKit = () => import('~/components/UiKit').then((m) => ({ Component: m.default }));

const loadLibraryRoute = () => import('./LibraryRoute').then((m) => ({ Component: m.default }));
const loadFilesRoute = () => import('./FilesRoute').then((m) => ({ Component: m.default }));
const loadToolsHubRoute = () =>
  import('~/components/ChatFirst/ToolsHub').then((m) => ({ Component: m.default }));
const loadChatFirstAuditRoute = () =>
  import('~/components/ChatFirst/ChatFirstAuditHistory').then((m) => ({ Component: m.default }));
const loadConnectorsRoute = () =>
  import('./ConnectorsRoute').then((m) => ({ Component: m.default }));
const loadStudyRoute = () => import('./StudyRoute').then((m) => ({ Component: m.default }));
const loadAudioOverviewsRoute = () =>
  import('./AudioOverviewsRoute').then((m) => ({ Component: m.default }));
const loadTasksRoute = () => import('./TasksRoute').then((m) => ({ Component: m.default }));
const loadCollaborationRoute = () =>
  import('./CollaborationRoute').then((m) => ({ Component: m.default }));
const loadBrowserAgentRoute = () =>
  import('./BrowserAgentRoute').then((m) => ({ Component: m.default }));
const loadCodingAgentRoute = () =>
  import('./CodingAgentRoute').then((m) => ({ Component: m.default }));
const loadEvalCompareRoute = () =>
  import('~/components/Nav/Settings/EvalComparePage').then((m) => ({ Component: m.default }));
const loadMcpRoute = () => import('./McpRoute').then((m) => ({ Component: m.default }));
const loadDeveloperRoute = () => import('./DeveloperRoute').then((m) => ({ Component: m.default }));
const loadOfficeRoute = () => import('./OfficeRoute').then((m) => ({ Component: m.default }));
const loadImageEditorRoute = () =>
  import('./ImageEditorRoute').then((m) => ({ Component: m.default }));
const loadEnterpriseRoute = () =>
  import('~/components/Enterprise').then((m) => ({ Component: m.EnterpriseRoute }));
const loadOrganizationInviteRoute = () =>
  import('~/components/Organizations/OrganizationInviteAccept').then((m) => ({
    Component: m.default,
  }));
const loadTodayRoute = () => import('./TodayRoute').then((m) => ({ Component: m.default }));
const loadDocumentAIRoute = () =>
  import('./DocumentAIRoute').then((m) => ({ Component: m.default }));
const loadTrustRoute = () => import('./TrustRoute').then((m) => ({ Component: m.default }));
const loadLanguageRoute = () => import('./LanguageRoute').then((m) => ({ Component: m.default }));
const loadMessagingRoute = () => import('./MessagingRoute').then((m) => ({ Component: m.default }));
const loadPaymentsRoute = () => import('./PaymentsRoute').then((m) => ({ Component: m.default }));
const loadTemplatesRoute = () => import('./TemplatesRoute').then((m) => ({ Component: m.default }));
const loadExpertsRoute = () => import('./ExpertsRoute').then((m) => ({ Component: m.default }));
const loadIndiaConnectorsRoute = () =>
  import('./IndiaConnectorsRoute').then((m) => ({ Component: m.default }));
const loadStudentRoute = () => import('./StudentRoute').then((m) => ({ Component: m.default }));
const loadMedicalRoute = () => import('./MedicalRoute').then((m) => ({ Component: m.default }));
const loadEngineeringRoute = () =>
  import('./EngineeringRoute').then((m) => ({ Component: m.default }));
const loadResearchRoute = () => import('./ResearchRoute').then((m) => ({ Component: m.default }));
const loadFounderRoute = () => import('./FounderRoute').then((m) => ({ Component: m.default }));
const loadBusinessRoute = () => import('./BusinessRoute').then((m) => ({ Component: m.default }));
const loadOfflineRoute = () => import('./OfflineRoute').then((m) => ({ Component: m.default }));

const loadWorkflowRoute = () =>
  import('./WorkflowRoute').then((m) => ({
    Component: m.default,
  }));

const loadProjectsView = () =>
  import('~/components/Projects').then((m) => ({
    Component: m.ProjectsView,
  }));

const loadProjectWorkspace = () =>
  import('~/components/Projects').then((m) => ({
    Component: m.ProjectWorkspace,
  }));

const loadKnowledgeView = () =>
  import('~/components/Knowledge').then((m) => ({
    Component: m.KnowledgeView,
  }));

const loadKnowledgeCollectionWorkspace = () =>
  import('~/components/Knowledge').then((m) => ({
    Component: m.KnowledgeCollectionWorkspace,
  }));

const baseEl = document.querySelector('base');
const baseHref = baseEl?.getAttribute('href') || '/';

export const router = createBrowserRouter(
  [
    {
      /** Public marketing pages. Deliberately outside AuthLayout: the auth
       *  provider redirects unauthenticated visitors to /login, which is
       *  exactly what a visitor evaluating the product should not hit. */
      path: '/welcome',
      lazy: loadPublicLanding,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/plans',
      lazy: loadPublicPricing,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/lucky-draw-rules',
      lazy: loadPublicDrawRules,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/help',
      lazy: loadPublicHelp,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/docs',
      lazy: loadPublicApiDocs,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/status',
      lazy: loadPublicStatus,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/changelog',
      lazy: loadPublicChangelog,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/trust-center',
      lazy: loadPublicTrustCenter,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/dpa',
      lazy: loadPublicDpa,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/subprocessors',
      lazy: loadPublicSubprocessors,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/sla',
      lazy: loadPublicSla,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/support',
      lazy: loadPublicSupport,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/ui-kit',
      lazy: loadUiKit,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: '/share',
      lazy: loadShareTargetRoute,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: 'share/:shareId',
      element: <ShareRoute />,
      errorElement: <RouteErrorBoundary />,
    },
    {
      path: 'oauth',
      errorElement: <RouteErrorBoundary />,
      children: [
        {
          path: 'success',
          element: <OAuthSuccess />,
        },
        {
          path: 'error',
          element: <OAuthError />,
        },
      ],
    },
    {
      path: '/',
      element: <StartupLayout />,
      errorElement: <RouteErrorBoundary />,
      children: [
        {
          path: 'register',
          element: <Registration />,
        },
        {
          path: 'forgot-password',
          element: <RequestPasswordReset />,
        },
        {
          path: 'reset-password',
          element: <ResetPassword />,
        },
      ],
    },
    {
      path: 'verify',
      element: <VerifyEmail />,
      errorElement: <RouteErrorBoundary />,
    },
    {
      element: <AuthLayout />,
      errorElement: <RouteErrorBoundary />,
      children: [
        {
          path: '/',
          element: <LoginLayout />,
          children: [
            {
              path: 'login',
              element: <Login />,
            },
            {
              path: 'login/2fa',
              element: <TwoFactorScreen />,
            },
          ],
        },
        dashboardRoutes,
        {
          path: '/',
          element: <Root />,
          children: [
            {
              index: true,
              element: <Navigate to="/home" replace={true} />,
            },
            {
              /**
               * Dedicated Home route. The onboarding surface (heading, subcopy,
               * mode chips) is rendered by the single new-conversation landing at
               * `/c/new`, so Home simply resolves there rather than duplicating
               * that surface on a second code path.
               */
              path: 'home',
              element: <Navigate to="/c/new" replace={true} />,
            },
            {
              path: 'c/:conversationId?',
              element: <ChatRoute />,
            },
            {
              path: 'search',
              element: <Search />,
            },
            {
              path: 'notifications',
              lazy: loadNotificationsRoute,
            },
            {
              path: 'onboarding',
              lazy: loadOnboardingCenter,
            },
            {
              path: 'prompts',
              element: <Navigate to="/c/new" replace={true} />,
            },
            {
              /** Prompts are created from a dialog, so there is no "new" page to land on */
              path: 'prompts/new',
              element: <Navigate to="/c/new" replace={true} />,
            },
            {
              path: 'prompts/:promptId',
              lazy: loadInlinePromptsView,
            },
            {
              path: 'skills',
              lazy: loadSkillsView,
            },
            {
              path: 'insights',
              lazy: loadInsightsView,
            },
            {
              path: 'data-lab',
              lazy: loadDataLabRoute,
            },
            {
              path: 'deep-research',
              lazy: loadDeepResearchRoute,
            },
            {
              path: 'canvas',
              lazy: loadCanvasRoute,
            },
            {
              path: 'artifacts',
              lazy: loadArtifactsRoute,
            },
            {
              path: 'voice',
              lazy: loadVoiceRoute,
            },
            {
              path: 'pricing',
              lazy: loadPricingView,
            },
            {
              path: 'lucky-draw',
              lazy: loadLuckyDraw,
            },
            {
              path: 'workflow',
              lazy: loadWorkflowRoute,
            },
            {
              path: 'skills/new',
              lazy: loadSkillsView,
            },
            {
              path: 'skills/:skillId',
              lazy: loadSkillsView,
            },
            {
              path: 'skills/:skillId/edit',
              lazy: loadSkillsView,
            },
            {
              path: 'projects',
              lazy: loadProjectsView,
            },
            {
              path: 'projects/:projectId',
              lazy: loadProjectWorkspace,
            },
            {
              path: 'knowledge',
              lazy: loadKnowledgeView,
            },
            {
              path: 'knowledge/:collectionId',
              lazy: loadKnowledgeCollectionWorkspace,
            },
            {
              path: 'library',
              lazy: loadLibraryRoute,
            },
            {
              path: 'files',
              lazy: loadFilesRoute,
            },
            {
              path: 'tools',
              lazy: loadToolsHubRoute,
            },
            {
              path: 'chat-first/audit',
              lazy: loadChatFirstAuditRoute,
            },
            {
              path: 'today',
              lazy: loadTodayRoute,
            },
            {
              path: 'document-ai',
              lazy: loadDocumentAIRoute,
            },
            {
              path: 'trust',
              lazy: loadTrustRoute,
            },
            {
              path: 'language',
              lazy: loadLanguageRoute,
            },
            {
              path: 'messaging',
              lazy: loadMessagingRoute,
            },
            {
              path: 'payments',
              lazy: loadPaymentsRoute,
            },
            {
              path: 'templates',
              lazy: loadTemplatesRoute,
            },
            {
              path: 'experts',
              lazy: loadExpertsRoute,
            },
            {
              path: 'india-connectors',
              lazy: loadIndiaConnectorsRoute,
            },
            {
              path: 'student',
              lazy: loadStudentRoute,
            },
            {
              path: 'medical',
              lazy: loadMedicalRoute,
            },
            {
              path: 'engineering',
              lazy: loadEngineeringRoute,
            },
            {
              path: 'research',
              lazy: loadResearchRoute,
            },
            {
              path: 'founder',
              lazy: loadFounderRoute,
            },
            {
              path: 'business',
              lazy: loadBusinessRoute,
            },
            {
              path: 'offline',
              lazy: loadOfflineRoute,
            },
            {
              path: 'connectors',
              lazy: loadConnectorsRoute,
            },
            {
              path: 'study',
              lazy: loadStudyRoute,
            },
            {
              path: 'audio-overviews',
              lazy: loadAudioOverviewsRoute,
            },
            {
              path: 'tasks',
              lazy: loadTasksRoute,
            },
            {
              path: 'collaboration',
              lazy: loadCollaborationRoute,
            },
            {
              path: 'browser-agent',
              lazy: loadBrowserAgentRoute,
            },
            {
              path: 'coding-agent',
              lazy: loadCodingAgentRoute,
            },
            {
              path: 'evals/compare',
              lazy: loadEvalCompareRoute,
            },
            {
              path: 'mcp',
              lazy: loadMcpRoute,
            },
            {
              path: 'developer',
              lazy: loadDeveloperRoute,
            },
            {
              path: 'office',
              lazy: loadOfficeRoute,
            },
            {
              path: 'image-editor',
              lazy: loadImageEditorRoute,
            },
            {
              path: 'organizations/:organizationId',
              lazy: loadOrganizationInviteRoute,
            },
            {
              path: 'organizations/:organizationId/accept',
              lazy: loadOrganizationInviteRoute,
            },
            {
              path: 'admin/enterprise',
              lazy: loadEnterpriseRoute,
            },
            {
              path: 'admin/flags',
              lazy: loadFeatureFlagsRoute,
            },
            {
              path: 'admin/console',
              lazy: loadAdminConsole,
            },
            {
              path: 'agents',
              element: (
                <MarketplaceProvider>
                  <AgentMarketplace />
                </MarketplaceProvider>
              ),
            },
            {
              path: 'agents/:category',
              element: (
                <MarketplaceProvider>
                  <AgentMarketplace />
                </MarketplaceProvider>
              ),
            },
          ],
        },
      ],
    },
  ],
  { basename: baseHref },
);
