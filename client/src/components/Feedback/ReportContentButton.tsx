import { useState } from 'react';
import { Flag } from 'lucide-react';
import { Button } from '@librechat/client';
import type { TContentReportTargetType } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { ReportContentDialog } from './ReportContentDialog';
import { useLocalize } from '~/hooks';

const CONTENT_SNAPSHOT_MAX = 4000;

export interface ReportContentButtonProps {
  targetType: TContentReportTargetType;
  targetId?: string;
  conversationId?: string;
  contentSnapshot: string;
  className?: string;
  size?: 'icon' | 'icon-sm';
}

/** Icon action that opens the content report dialog; the dialog mounts on demand. */
export default function ReportContentButton({
  targetType,
  targetId,
  conversationId,
  contentSnapshot,
  className,
  size = 'icon',
}: ReportContentButtonProps) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={size}
        className={className}
        aria-label={localize('com_ui_report_content' as TranslationKeys)}
        onClick={() => setOpen(true)}
      >
        <Flag className="size-4" aria-hidden="true" />
      </Button>
      {open && (
        <ReportContentDialog
          open={open}
          onOpenChange={setOpen}
          targetType={targetType}
          targetId={targetId}
          conversationId={conversationId}
          contentSnapshot={contentSnapshot.slice(0, CONTENT_SNAPSHOT_MAX)}
        />
      )}
    </>
  );
}
