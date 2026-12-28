/* eslint-disable no-nested-ternary */
import { useState, lazy, Suspense } from 'react';
import { Spinner, useMediaQuery } from '@librechat/client';
import { PermissionTypes, Permissions } from 'librechat-data-provider';
import { ArrowLeft, FileText, FolderTree, Sparkles, Store } from 'lucide-react';
import { Navigate, useNavigate, useParams, useLocation, useSearchParams } from 'react-router-dom';
import { MARKETPLACE_LABELS } from '~/components/Skills/marketplace/labels';
import SkillFileViewer from '~/components/Skills/display/SkillFileViewer';
import { CreateSkillForm, SkillForm } from '~/components/Skills/forms';
import { useHasAccess, useAuthContext, useLocalize } from '~/hooks';
import SkillDetail from '~/components/Skills/display/SkillDetail';
import SkillState from '~/components/Skills/display/SkillState';
import OpenSidebar from '~/components/Chat/Menus/OpenSidebar';
import { WorkspaceShell } from '~/components/Workspace';
import { useGetSkillByIdQuery } from '~/data-provider';

/** Loaded on demand — the node tree and editor are heavy and only used by the Files tab. */
const SkillTreeWorkspace = lazy(() => import('~/components/Skills/tree/SkillTreeWorkspace'));
const MarketplacePanel = lazy(() => import('~/components/Skills/marketplace/MarketplacePanel'));

/**
 * Skill detail / edit / create route content.
 *
 * Reader-first: the default `/skills/:skillId` shows the read-only
 * `SkillDetail` view (rendered markdown, metadata, source toggle).
 * Edit is reached via `/skills/:skillId/edit` or the Edit button.
 * Create is reached via `/skills/new`.
 */
export default function SkillsView() {
  const { skillId } = useParams();
  const location = useLocation();
  const localize = useLocalize();
  const { user, roles } = useAuthContext();

  const hasAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const hasCreateAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.CREATE,
  });

  const isCreate = location.pathname.endsWith('/new');
  const isEdit = location.pathname.endsWith('/edit');

  const rolesLoaded = user?.role != null && roles?.[user.role] != null;
  if (!rolesLoaded) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-presentation">
        <Spinner className="text-text-secondary" aria-label={localize('com_ui_loading')} />
      </div>
    );
  }

  if (!hasAccess) {
    return <Navigate to="/c/new" replace />;
  }

  if (isCreate && !hasCreateAccess) {
    return <Navigate to="/skills" replace />;
  }

  if (isCreate) {
    return <CreateView />;
  }

  // No skill selected — empty state
  if (!skillId) {
    return (
      <div className="flex h-full w-full flex-col bg-presentation">
        <MobileSidebarToggle />
        <div className="flex flex-1 flex-col items-center justify-center">
          <SkillState
            title={localize('com_ui_skill_no_selection')}
            description={localize('com_ui_skill_no_selection_desc')}
          />
        </div>
      </div>
    );
  }

  return isEdit ? <EditView skillId={skillId} /> : <DetailView skillId={skillId} />;
}

function CreateView() {
  const localize = useLocalize();
  return (
    <div className="flex h-full w-full flex-col bg-presentation">
      <MobileSidebarToggle />
      <div className="min-h-0 flex-1">
        <WorkspaceShell
          title={localize('com_ui_skill_create_title')}
          description={localize('com_ui_skill_description_field_hint')}
          icon={<Sparkles className="size-4" aria-hidden="true" />}
          contentClassName="mx-auto w-full max-w-4xl overflow-y-auto p-4 sm:p-6"
        >
          <CreateSkillForm />
        </WorkspaceShell>
      </div>
    </div>
  );
}

/** Read-only detail view — the default when clicking a skill. */
function DetailView({ skillId }: { skillId: string }) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeFile = searchParams.get('file');
  const skillQuery = useGetSkillByIdQuery(skillId, { enabled: !!skillId });

  // Show file content when a file is selected from the sidebar tree
  if (activeFile) {
    return (
      <div className="flex h-full w-full flex-col bg-presentation">
        <MobileSidebarToggle />
        <SkillFileViewer skillId={skillId} relativePath={activeFile} />
      </div>
    );
  }

  if (skillQuery.isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-presentation">
        <Spinner className="text-text-secondary" aria-label={localize('com_ui_loading')} />
      </div>
    );
  }

  if (skillQuery.isError || !skillQuery.data) {
    return (
      <div className="flex h-full w-full flex-col bg-presentation">
        <MobileSidebarToggle />
        <SkillState
          variant="error"
          title={localize('com_ui_skill_not_found')}
          description={localize('com_ui_skill_not_found_description')}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col bg-presentation">
      <MobileSidebarToggle />
      <SkillDetail
        skill={skillQuery.data}
        onEdit={() => navigate(`/skills/${skillId}/edit`)}
        onDelete={() => navigate('/skills', { replace: true })}
      />
    </div>
  );
}

/** Edit view — the metadata form ("Details") and the node tree ("Files"). */
function EditView({ skillId }: { skillId: string }) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const [panel, setPanel] = useState<'details' | 'files' | 'marketplace'>('details');

  return (
    <div className="flex h-full w-full flex-col bg-presentation">
      <MobileSidebarToggle />
      <div className="min-h-0 flex-1">
        <WorkspaceShell
          title={localize('com_ui_skill_edit_title')}
          icon={<FileText className="size-4" aria-hidden="true" />}
          actions={
            <button
              type="button"
              onClick={() => navigate(`/skills/${skillId}`)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-light px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              aria-label={localize('com_ui_back')}
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {localize('com_ui_back')}
            </button>
          }
          tabs={[
            {
              id: 'details',
              label: localize('com_ui_details'),
              icon: <FileText className="size-3.5" aria-hidden="true" />,
            },
            {
              id: 'files',
              label: localize('com_ui_files'),
              icon: <FolderTree className="size-3.5" aria-hidden="true" />,
            },
            {
              id: 'marketplace',
              label: localize(MARKETPLACE_LABELS.heading),
              icon: <Store className="size-3.5" aria-hidden="true" />,
            },
          ]}
          activeTab={panel}
          onTabChange={(id) => setPanel(id as 'details' | 'files' | 'marketplace')}
          contentClassName={panel === 'details' ? 'overflow-y-auto' : 'overflow-hidden'}
        >
          {panel === 'details' ? (
            <div className="mx-auto w-full max-w-4xl p-4 sm:p-6">
              <SkillForm skillId={skillId} />
            </div>
          ) : panel === 'files' ? (
            <div className="h-full min-h-0">
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center">
                    <Spinner
                      className="text-text-secondary"
                      aria-label={localize('com_ui_loading')}
                    />
                  </div>
                }
              >
                <SkillTreeWorkspace skillId={skillId} />
              </Suspense>
            </div>
          ) : (
            <div className="h-full min-h-0 overflow-y-auto">
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center">
                    <Spinner
                      className="text-text-secondary"
                      aria-label={localize('com_ui_loading')}
                    />
                  </div>
                }
              >
                <MarketplacePanel kind="skill" />
              </Suspense>
            </div>
          )}
        </WorkspaceShell>
      </div>
    </div>
  );
}

/** Sidebar reopen affordance for small screens, where the drawer is the only navigation. */
function MobileSidebarToggle() {
  const isSmallScreen = useMediaQuery('(max-width: 768px)');
  if (!isSmallScreen) {
    return null;
  }
  return (
    <div className="flex shrink-0 items-center px-4 pt-3">
      <OpenSidebar />
    </div>
  );
}
