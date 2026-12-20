import { useMemo, useState } from 'react';
import { Button, Spinner } from '@librechat/client';
import { FileText, LibraryBig, Link2, Unlink } from 'lucide-react';
import {
  useGetFiles,
  useKnowledgeCollectionsQuery,
  useUpdateProjectMutation,
} from '~/data-provider';
import { MAX_CHAT_PROJECT_LINKED_IDS, toUpdateProjectRequest } from './projectContext';
import { useLocalize } from '~/hooks';

type ProjectKnowledgeProps = {
  projectId: string;
  knowledgeCollectionIds?: string[];
  fileIds?: string[];
  canEdit: boolean;
};

/**
 * Knowledge collections and files linked to the project. Linking stores only the
 * ids on the project; names are resolved from the existing Knowledge/Files
 * queries when available and fall back to the id otherwise.
 */
export default function ProjectKnowledge({
  projectId,
  knowledgeCollectionIds,
  fileIds,
  canEdit,
}: ProjectKnowledgeProps) {
  const localize = useLocalize();
  const updateProject = useUpdateProjectMutation();
  const collectionsQuery = useKnowledgeCollectionsQuery();
  const filesQuery = useGetFiles({ enabled: true });
  const [failed, setFailed] = useState(false);

  const linkedCollections = knowledgeCollectionIds ?? [];
  const linkedFiles = fileIds ?? [];
  const collections = useMemo(
    () => collectionsQuery.data?.collections ?? [],
    [collectionsQuery.data],
  );
  const files = useMemo(
    () => (Array.isArray(filesQuery.data) ? filesQuery.data : []),
    [filesQuery.data],
  );

  const collectionName = (id: string) =>
    collections.find((collection) => collection.id === id)?.name ?? id;
  const fileName = (id: string) =>
    files.find((file) => file.file_id === id || file._id === id)?.filename ?? id;

  const save = (patch: { knowledgeCollectionIds?: string[]; fileIds?: string[] }) => {
    setFailed(false);
    updateProject.mutate(toUpdateProjectRequest(projectId, patch), {
      onError: () => setFailed(true),
    });
  };

  const unlinkCollection = (id: string) =>
    save({ knowledgeCollectionIds: linkedCollections.filter((item) => item !== id) });
  const linkCollection = (id: string) => {
    if (linkedCollections.includes(id) || linkedCollections.length >= MAX_CHAT_PROJECT_LINKED_IDS) {
      return;
    }
    save({ knowledgeCollectionIds: [...linkedCollections, id] });
  };
  const unlinkFile = (id: string) => save({ fileIds: linkedFiles.filter((item) => item !== id) });
  const linkFile = (id: string) => {
    if (linkedFiles.includes(id) || linkedFiles.length >= MAX_CHAT_PROJECT_LINKED_IDS) {
      return;
    }
    save({ fileIds: [...linkedFiles, id] });
  };

  const availableCollections = collections.filter(
    (collection) => !linkedCollections.includes(collection.id),
  );
  const availableFiles = files.filter(
    (file) => !linkedFiles.includes(file.file_id) && !(file._id && linkedFiles.includes(file._id)),
  );
  const busy = updateProject.isLoading;

  return (
    <div className="flex flex-col gap-5">
      <section
        aria-labelledby="project-knowledge-collections-heading"
        className="rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5"
      >
        <div className="flex items-center gap-2">
          <LibraryBig className="h-4 w-4 text-text-secondary" aria-hidden="true" />
          <h2
            id="project-knowledge-collections-heading"
            className="flex items-baseline gap-2 text-sm font-semibold tracking-tight text-text-primary"
          >
            {localize('com_ui_project_knowledge')}
            <span className="text-xs font-normal tabular-nums text-text-secondary">
              {linkedCollections.length}
            </span>
          </h2>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-text-secondary">
          {localize('com_ui_project_knowledge_description')}
        </p>

        {linkedCollections.length === 0 ? (
          <p className="mt-3 text-sm text-text-secondary">
            {localize('com_ui_project_knowledge_empty')}
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {linkedCollections.map((id) => (
              <li
                key={id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-primary px-3 py-2"
              >
                <span className="min-w-0 truncate text-sm text-text-primary">
                  {collectionName(id)}
                </span>
                {canEdit ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => unlinkCollection(id)}
                    aria-label={`${localize('com_ui_project_unlink')}: ${collectionName(id)}`}
                  >
                    <Unlink className="h-4 w-4" aria-hidden="true" />
                    {localize('com_ui_project_unlink')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {canEdit && availableCollections.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_project_link_existing')}
            </h3>
            <ul className="mt-2 flex flex-col gap-2">
              {availableCollections.map((collection) => (
                <li
                  key={collection.id}
                  className="flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 hover:bg-surface-hover"
                >
                  <span className="min-w-0 truncate text-sm text-text-primary">
                    {collection.name}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || linkedCollections.length >= MAX_CHAT_PROJECT_LINKED_IDS}
                    onClick={() => linkCollection(collection.id)}
                    aria-label={`${localize('com_ui_project_link')}: ${collection.name}`}
                  >
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                    {localize('com_ui_project_link')}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="project-knowledge-files-heading"
        className="rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5"
      >
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-text-secondary" aria-hidden="true" />
          <h2
            id="project-knowledge-files-heading"
            className="flex items-baseline gap-2 text-sm font-semibold tracking-tight text-text-primary"
          >
            {localize('com_ui_project_files')}
            <span className="text-xs font-normal tabular-nums text-text-secondary">
              {linkedFiles.length}
            </span>
          </h2>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-text-secondary">
          {localize('com_ui_project_files_description')}
        </p>

        {linkedFiles.length === 0 ? (
          <p className="mt-3 text-sm text-text-secondary">
            {localize('com_ui_project_files_empty')}
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {linkedFiles.map((id) => (
              <li
                key={id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-primary px-3 py-2"
              >
                <span className="min-w-0 truncate text-sm text-text-primary">{fileName(id)}</span>
                {canEdit ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => unlinkFile(id)}
                    aria-label={`${localize('com_ui_project_unlink')}: ${fileName(id)}`}
                  >
                    <Unlink className="h-4 w-4" aria-hidden="true" />
                    {localize('com_ui_project_unlink')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {canEdit && availableFiles.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-xs font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_project_link_existing')}
            </h3>
            <ul className="mt-2 flex flex-col gap-2">
              {availableFiles.map((file) => (
                <li
                  key={file.file_id}
                  className="flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 hover:bg-surface-hover"
                >
                  <span className="min-w-0 truncate text-sm text-text-primary">
                    {file.filename}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || linkedFiles.length >= MAX_CHAT_PROJECT_LINKED_IDS}
                    onClick={() => linkFile(file.file_id)}
                    aria-label={`${localize('com_ui_project_link')}: ${file.filename}`}
                  >
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                    {localize('com_ui_project_link')}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {busy ? (
        <div role="status" className="flex items-center gap-2 text-xs text-text-secondary">
          <Spinner className="size-4" aria-hidden="true" />
          {localize('com_ui_loading')}
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className="text-xs text-text-destructive">
          {localize('com_ui_project_context_error')}
        </p>
      ) : null}
    </div>
  );
}
