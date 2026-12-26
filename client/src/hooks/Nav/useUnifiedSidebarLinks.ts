import { useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUserKeyQuery } from 'librechat-data-provider/react-query';
import { getConfigDefaults, getEndpointField } from 'librechat-data-provider';
import {
  BarChart3,
  Bot,
  Code2,
  FileText,
  FolderOpen,
  GraduationCap,
  Headphones,
  Image as ImageIcon,
  LibraryBig,
  ListChecks,
  Mic,
  Microscope,
  MessagesSquare,
  PanelsTopLeft,
  Plug,
  Table2,
  Users,
  Workflow,
} from 'lucide-react';
import type { TEndpointsConfig } from 'librechat-data-provider';
import type { NavLink } from '~/common';
import { useGetEndpointsQuery, useGetStartupConfig, useInsightsAccessQuery } from '~/data-provider';
import ConversationsSection from '~/components/UnifiedSidebar/ConversationsSection';
import { useKnowledgeCollectionsEnabledQuery } from '~/data-provider';
import { useAuthContext, type TranslationKeys } from '~/hooks';
import useSideNavLinks from '~/hooks/Nav/useSideNavLinks';
import store from '~/store';

const defaultInterface = getConfigDefaults().interface;

/** The id the rail matches the active panel against, and so has to match the one
 *  `resolveActivePanel` compares with — the first link in the list when the
 *  saved panel is not among them. */
const KNOWLEDGE_PANEL_ID = 'knowledge';

/**
 * The label the rail shows while `rag.disabled` is on.
 *
 * The entry used to be removed outright, which made the page's own disabled state
 * reachable only by typing `/knowledge` — on a default install, where `rag.disabled`
 * is `true`, most users would never learn the feature exists at all. A disabled
 * entry was the obvious alternative and does not work: `NavIconButton` renders the
 * label into a `TooltipAnchor` around a `disabled` button, and a disabled button
 * takes neither pointer nor keyboard focus, so the explanation would never be
 * shown to anyone. So the entry stays present and *navigable* — the label names
 * the state before the click, and `/knowledge` carries the full "ask an
 * administrator" copy. A settings-page link was rejected in favour of this
 * because the feature has no settings surface of its own, so the link would have
 * been filed under a settings entry a user has to go looking for.
 */
const KNOWLEDGE_DISABLED_TITLE = 'com_ui_knowledge_nav_disabled' as TranslationKeys;

export default function useUnifiedSidebarLinks() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthContext();
  /** Selector instead of the full conversation atom: the links only depend on
   * the endpoint, so parameter edits and other conversation writes stay out. */
  const endpoint = useRecoilValue(store.conversationEndpointByIndex(0)) ?? undefined;
  const { data: startupConfig } = useGetStartupConfig();
  const { data: endpointsConfig = {} as TEndpointsConfig } = useGetEndpointsQuery();
  const isKnowledgeRoute = location.pathname.startsWith('/knowledge');

  const interfaceConfig = useMemo(
    () => startupConfig?.interface ?? defaultInterface,
    [startupConfig],
  );
  const insightsFeatureEnabled = startupConfig?.insightsEnabled === true;
  const isInsightsRoute = location.pathname.startsWith('/insights');
  const isDataLabRoute = location.pathname.startsWith('/data-lab');
  const isDeepResearchRoute = location.pathname.startsWith('/deep-research');
  const isCanvasRoute = location.pathname.startsWith('/canvas');
  const isArtifactsRoute = location.pathname.startsWith('/artifacts');
  const isVoiceRoute = location.pathname.startsWith('/voice');
  const isWorkflowRoute = location.pathname.startsWith('/workflow');
  const isConnectorsRoute = location.pathname.startsWith('/connectors');
  const isStudyRoute = location.pathname.startsWith('/study');
  const isAudioOverviewsRoute = location.pathname.startsWith('/audio-overviews');
  const isTasksRoute = location.pathname.startsWith('/tasks');
  const isCollaborationRoute = location.pathname.startsWith('/collaboration');
  const isBrowserAgentRoute = location.pathname.startsWith('/browser-agent');
  const isDeveloperRoute = location.pathname.startsWith('/developer');
  const isOfficeRoute = location.pathname.startsWith('/office');
  const isImageEditorRoute = location.pathname.startsWith('/image-editor');
  const { data: insightsAccess, isLoading: isInsightsAccessLoading } = useInsightsAccessQuery(
    user?.id,
    {
      enabled: !!user && insightsFeatureEnabled && !isInsightsRoute,
    },
  );

  /** `rag.disabled` is the only signal knowledge has — there is no startup-config
   *  flag or permission for it — and the server answers 503 on every knowledge
   *  route when it is on, so the link's whole existence is decided by that probe.
   *  The entry waits for that answer rather than rendering a guess: `NavIconButton`
   *  takes the label from `link.title` and nothing else, so the only way to name
   *  the state before the click is to already know it, and an entry that appeared
   *  under one name and re-labelled itself a moment later would be worse than one
   *  that arrives ready. */
  const { disabled: isKnowledgeDisabled, isLoading: isKnowledgeProbeLoading } =
    useKnowledgeCollectionsEnabledQuery();

  const endpointType = useMemo(
    () => getEndpointField(endpointsConfig, endpoint, 'type'),
    [endpoint, endpointsConfig],
  );

  const userProvidesKey = useMemo(
    () => !!(endpointsConfig?.[endpoint ?? '']?.userProvide ?? false),
    [endpointsConfig, endpoint],
  );

  const { data: keyExpiry = { expiresAt: undefined } } = useUserKeyQuery(endpoint ?? '');

  const keyProvided = useMemo(
    () => (userProvidesKey ? !!(keyExpiry.expiresAt ?? '') : true),
    [keyExpiry.expiresAt, userProvidesKey],
  );

  const sideNavLinks = useSideNavLinks({
    keyProvided,
    endpoint,
    endpointType,
    interfaceConfig,
    endpointsConfig,
    includeHidePanel: false,
  });

  const links = useMemo(() => {
    const conversationLink: NavLink = {
      title: 'com_ui_chat_history',
      label: '',
      icon: MessagesSquare,
      id: 'conversations',
      Component: ConversationsSection,
    };

    const nextLinks = [...sideNavLinks];
    const insertAfterMcpBuilder = (link: NavLink) => {
      const mcpIndex = nextLinks.findIndex((next) => next.id === 'mcp-builder');
      nextLinks.splice(mcpIndex >= 0 ? mcpIndex + 1 : nextLinks.length, 0, link);
    };

    if (!isKnowledgeProbeLoading) {
      insertAfterMcpBuilder({
        /** Names the state rather than the feature while it is off: the icon rail's
         *  only text is this label (tooltip and `aria-label` alike), so it is the
         *  one place a user learns the feature exists and is unavailable before
         *  clicking anything. */
        title: isKnowledgeDisabled ? KNOWLEDGE_DISABLED_TITLE : 'com_ui_knowledge',
        label: '',
        icon: LibraryBig,
        id: KNOWLEDGE_PANEL_ID,
        onClick: () => {
          if (isKnowledgeRoute) {
            /** Already here: navigating would push a second history entry, so Back
             *  would have to be pressed twice to leave. */
            return;
          }
          if (isKnowledgeDisabled) {
            /** No `?new=1` while the switch is on: the page has nothing to create
             *  into and the parameter would only be stripped again. */
            navigate('/knowledge');
            return;
          }
          /** `?new=1` is the list page's "open the create dialog" signal, and the
           *  nav is the only entry point that reaches the knowledge feature from
           *  anywhere else in the app — landing on an empty list and having to
           *  find the button is what made the parameter look like dead code. */
          navigate('/knowledge?new=1');
        },
      });
    }

    if (
      insightsFeatureEnabled &&
      (isInsightsRoute || isInsightsAccessLoading || insightsAccess?.access === true)
    ) {
      insertAfterMcpBuilder({
        title: 'com_insights_navigation',
        label: '',
        icon: BarChart3,
        id: 'insights',
        disabled: !isInsightsRoute && isInsightsAccessLoading,
        onClick: () => {
          /** The derived flag rather than `location.pathname`: it is the same
           *  test, it is already a dependency of this memo, and reading the
           *  pathname out of the captured `location` here is the one thing that
           *  would let the memo serve a stale answer. */
          if (!isInsightsRoute) {
            navigate('/insights');
          }
        },
      });
    }

    if (!isDataLabRoute) {
      insertAfterMcpBuilder({
        title: 'com_ui_data_lab_title',
        label: '',
        icon: Table2,
        id: 'data-lab',
        onClick: () => navigate('/data-lab'),
      });
    }

    if (!isDeepResearchRoute) {
      insertAfterMcpBuilder({
        title: 'com_ui_deep_research_feature_title',
        label: '',
        icon: Microscope,
        id: 'deep-research',
        onClick: () => navigate('/deep-research'),
      });
    }

    if (!isCanvasRoute) {
      insertAfterMcpBuilder({
        title: 'com_ui_canvas_title',
        label: '',
        icon: PanelsTopLeft,
        id: 'canvas',
        onClick: () => navigate('/canvas'),
      });
    }

    if (!isArtifactsRoute) {
      insertAfterMcpBuilder({
        title: 'com_ui_artifacts',
        label: '',
        icon: FolderOpen,
        id: 'artifacts',
        onClick: () => navigate('/artifacts'),
      });
    }

    if (!isVoiceRoute) {
      insertAfterMcpBuilder({
        title: 'com_ui_voice_title',
        label: '',
        icon: Mic,
        id: 'voice',
        onClick: () => navigate('/voice'),
      });
    }

    if (!isWorkflowRoute) {
      insertAfterMcpBuilder({
        title: 'com_ui_workflow_title',
        label: '',
        icon: Workflow,
        id: 'workflow',
        onClick: () => navigate('/workflow'),
      });
    }

    const extraLinks = [
      {
        id: 'connectors',
        title: 'com_ui_connectors_title',
        icon: Plug,
        path: '/connectors',
        hidden: isConnectorsRoute,
      },
      {
        id: 'study',
        title: 'com_ui_study_title',
        icon: GraduationCap,
        path: '/study',
        hidden: isStudyRoute,
      },
      {
        id: 'tasks',
        title: 'com_ui_tasks',
        icon: ListChecks,
        path: '/tasks',
        hidden: isTasksRoute,
      },
      {
        id: 'office',
        title: 'com_ui_office_title',
        icon: FileText,
        path: '/office',
        hidden: isOfficeRoute,
      },
      {
        id: 'audio-overviews',
        title: 'com_ui_audio_overviews_title',
        icon: Headphones,
        path: '/audio-overviews',
        hidden: isAudioOverviewsRoute,
      },
      {
        id: 'image-editor',
        title: 'com_ui_image_editor_title',
        icon: ImageIcon,
        path: '/image-editor',
        hidden: isImageEditorRoute,
      },
      {
        id: 'browser-agent',
        title: 'com_ui_browser_agent_title',
        icon: Bot,
        path: '/browser-agent',
        hidden: isBrowserAgentRoute,
      },
      {
        id: 'collaboration',
        title: 'com_ui_collab_title',
        icon: Users,
        path: '/collaboration',
        hidden: isCollaborationRoute,
      },
      {
        id: 'developer',
        title: 'com_ui_developer_title',
        icon: Code2,
        path: '/developer',
        hidden: isDeveloperRoute,
      },
    ];
    for (const entry of extraLinks) {
      if (!entry.hidden) {
        insertAfterMcpBuilder({
          title: entry.title as TranslationKeys,
          label: '',
          icon: entry.icon,
          id: entry.id,
          onClick: () => navigate(entry.path),
        });
      }
    }

    return [conversationLink, ...nextLinks];
  }, [
    insightsAccess?.access,
    insightsFeatureEnabled,
    isArtifactsRoute,
    isCanvasRoute,
    isDataLabRoute,
    isDeepResearchRoute,
    isInsightsAccessLoading,
    isInsightsRoute,
    isKnowledgeDisabled,
    isKnowledgeProbeLoading,
    isKnowledgeRoute,
    isVoiceRoute,
    isWorkflowRoute,
    isConnectorsRoute,
    isStudyRoute,
    isAudioOverviewsRoute,
    isTasksRoute,
    isCollaborationRoute,
    isBrowserAgentRoute,
    isDeveloperRoute,
    isOfficeRoute,
    isImageEditorRoute,
    navigate,
    sideNavLinks,
  ]);

  return links;
}
