import { useState } from 'react';
import { Briefcase, CalendarCheck, GraduationCap, ListChecks } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { WorkspaceShell } from '~/components/Workspace';
import PlacementTab from './PlacementTab';
import ExamPrepTab from './ExamPrepTab';
import SemesterTab from './SemesterTab';
import { useLocalize } from '~/hooks';

export default function StudentWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [activeTab, setActiveTab] = useState('semester');
  const tabs: WorkspaceTab[] = [
    {
      id: 'semester',
      label: l('com_ui_india_student_tab_semester', 'Semester'),
      icon: <CalendarCheck className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'exam-prep',
      label: l('com_ui_india_student_tab_exam_prep', 'Exam Prep'),
      icon: <ListChecks className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'placement',
      label: l('com_ui_india_student_tab_placement', 'Placement'),
      icon: <Briefcase className="size-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <WorkspaceShell
      title={l('com_ui_india_student_workspace_title', 'Student workspace')}
      description={l(
        'com_ui_india_student_workspace_description',
        'Attendance, exam preparation and placement tools built for Indian students.',
      )}
      icon={<GraduationCap className="size-4" aria-hidden="true" />}
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      <div className="p-4 sm:p-6">
        {activeTab === 'semester' ? <SemesterTab /> : null}
        {activeTab === 'exam-prep' ? <ExamPrepTab /> : null}
        {activeTab === 'placement' ? <PlacementTab /> : null}
      </div>
    </WorkspaceShell>
  );
}
