import { memo } from 'react';
import { FilePlus, RefreshCw, Upload } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface TreeToolbarProps {
  canEdit: boolean;
  isRefreshing: boolean;
  onNewFile: () => void;
  onUpload: () => void;
  onRefresh: () => void;
}

function ToolbarButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="inline-flex size-7 items-center justify-center rounded-md bg-transparent text-text-tertiary transition-colors duration-100 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}

function TreeToolbar({ canEdit, isRefreshing, onNewFile, onUpload, onRefresh }: TreeToolbarProps) {
  const localize = useLocalize();

  return (
    <div
      className="flex shrink-0 items-center gap-1 border-b border-border-light px-2 py-1.5"
      role="toolbar"
      aria-label={localize('com_ui_files')}
    >
      <ToolbarButton
        label={localize('com_ui_skill_new_file')}
        disabled={!canEdit}
        onClick={onNewFile}
      >
        <FilePlus className="size-3.5" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton
        label={localize('com_ui_skill_upload_file')}
        disabled={!canEdit}
        onClick={onUpload}
      >
        <Upload className="size-3.5" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label={localize('com_ui_refresh')} onClick={onRefresh}>
        <RefreshCw className={cn('size-3.5', isRefreshing && 'animate-spin')} aria-hidden="true" />
      </ToolbarButton>
    </div>
  );
}

export default memo(TreeToolbar);
