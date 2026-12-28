import { useEffect } from 'react';
import { CalendarClock } from 'lucide-react';
import { EmptyState } from '@librechat/client';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import SchedulePanel from '~/components/SidePanel/Schedules/SchedulePanel';
import ScheduleHealthPanel from './ScheduleHealthPanel';
import { useSchedulesQuery } from '~/data-provider';
import { useHasAccess, useLocalize } from '~/hooks';

interface LibrarySchedulesProps {
  onCountChange?: (count: number | null) => void;
}

function LibrarySchedulesContent({ onCountChange }: LibrarySchedulesProps) {
  const { data } = useSchedulesQuery();
  const total = data?.schedules?.length ?? null;

  useEffect(() => {
    onCountChange?.(total);
  }, [total, onCountChange]);

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col">
      <ScheduleHealthPanel />
      <SchedulePanel />
    </div>
  );
}

export default function LibrarySchedules({ onCountChange }: LibrarySchedulesProps) {
  const localize = useLocalize();
  const hasUseAccess = useHasAccess({
    permissionType: PermissionTypes.SCHEDULES,
    permission: Permissions.USE,
  });

  useEffect(() => {
    if (!hasUseAccess) {
      onCountChange?.(null);
    }
  }, [hasUseAccess, onCountChange]);

  if (!hasUseAccess) {
    return (
      <div role="status" className="mx-auto w-full max-w-5xl">
        <EmptyState
          icon={CalendarClock}
          title={localize('com_ui_no_schedules_title')}
          className="py-12"
        />
      </div>
    );
  }

  return <LibrarySchedulesContent onCountChange={onCountChange} />;
}
