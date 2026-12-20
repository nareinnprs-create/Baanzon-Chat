import { useEffect } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, EmptyState } from '@librechat/client';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import MemoryPanel from '~/components/SidePanel/Memories/MemoryPanel';
import { useHasAccess, useLocalize } from '~/hooks';
import { useMemoriesQuery } from '~/data-provider';

interface LibraryMemoriesProps {
  onCountChange?: (count: number | null) => void;
}

export default function LibraryMemories({ onCountChange }: LibraryMemoriesProps) {
  const localize = useLocalize();
  const hasReadAccess = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.READ,
  });
  const { data, isError, refetch } = useMemoriesQuery();

  const total = hasReadAccess ? (data?.memories?.length ?? null) : null;
  useEffect(() => {
    onCountChange?.(total);
  }, [total, onCountChange]);

  if (hasReadAccess && isError) {
    return (
      <div role="alert" className="mx-auto w-full max-w-5xl">
        <EmptyState
          icon={TriangleAlert}
          title={localize('com_ui_memory_error')}
          description={localize('com_ui_error_connection')}
          className="py-12"
          action={
            <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
              {localize('com_ui_retry')}
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col">
      <MemoryPanel />
    </div>
  );
}
