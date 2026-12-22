import { useState } from 'react';
import { Briefcase, CalendarCheck, GraduationCap, ListChecks } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import { WorkspaceShell } from '~/components/Workspace';
import PlacementTab from './PlacementTab';
import ExamPrepTab from './ExamPrepTab';
import SemesterTab from './SemesterTab';

export default function StudentWorkspace() {
  const [activeTab, setActiveTab] = useState('semester');
  const tabs: WorkspaceTab[] = [
    {
      id: 'semester',
      label: 'Semester',
      icon: <CalendarCheck className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'exam-prep',
      label: 'Exam Prep',
      icon: <ListChecks className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'placement',
      label: 'Placement',
      icon: <Briefcase className="size-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <WorkspaceShell
      title="Student workspace"
      description="Attendance, exam preparation and placement tools built for Indian students."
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
