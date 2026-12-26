import { useAtom } from 'jotai';
import { Button } from '@librechat/client';
import {
  Activity,
  Archive,
  BarChart3,
  Building2,
  FileArchive,
  Globe,
  KeyRound,
  ScrollText,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { EnterpriseTab } from './store';
import DomainVerificationPanel from './DomainVerificationPanel';
import RetentionPoliciesPanel from './RetentionPoliciesPanel';
import ComplianceExportPanel from './ComplianceExportPanel';
import UsageAnalyticsPanel from './UsageAnalyticsPanel';
import { AdminHeader, localizeKey } from '../Admin';
import SystemStatusPanel from './SystemStatusPanel';
import ScimTokensPanel from './ScimTokensPanel';
import AuditLogPanel from './AuditLogPanel';
import { enterpriseTabAtom } from './store';
import { useLocalize } from '~/hooks';

const TABS: Array<{ id: EnterpriseTab; labelKey: string; icon: LucideIcon }> = [
  { id: 'scim', labelKey: 'com_ui_enterprise_tab_scim', icon: KeyRound },
  { id: 'audit', labelKey: 'com_ui_enterprise_tab_audit', icon: ScrollText },
  { id: 'retention', labelKey: 'com_ui_enterprise_tab_retention', icon: Archive },
  { id: 'domains', labelKey: 'com_ui_enterprise_tab_domains', icon: Globe },
  { id: 'compliance', labelKey: 'com_ui_enterprise_tab_compliance', icon: FileArchive },
  { id: 'usage', labelKey: 'com_ui_enterprise_tab_usage', icon: BarChart3 },
  { id: 'status', labelKey: 'com_ui_enterprise_tab_status', icon: Activity },
];

export default function EnterpriseManagement() {
  const localize = useLocalize();
  const [tab, setTab] = useAtom(enterpriseTabAtom);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4">
      <AdminHeader
        title={localizeKey(localize, 'com_ui_enterprise_title')}
        description={localizeKey(localize, 'com_ui_enterprise_description')}
        icon={Building2}
        headingLevel={2}
      />
      <nav
        aria-label={localizeKey(localize, 'com_ui_enterprise_title')}
        className="flex flex-wrap items-center gap-2"
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <Button
              key={item.id}
              size="sm"
              variant={active ? 'default' : 'outline'}
              aria-pressed={active}
              onClick={() => setTab(item.id)}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {localizeKey(localize, item.labelKey)}
            </Button>
          );
        })}
      </nav>
      {tab === 'scim' && <ScimTokensPanel />}
      {tab === 'audit' && <AuditLogPanel />}
      {tab === 'retention' && <RetentionPoliciesPanel />}
      {tab === 'domains' && <DomainVerificationPanel />}
      {tab === 'compliance' && <ComplianceExportPanel />}
      {tab === 'usage' && <UsageAnalyticsPanel />}
      {tab === 'status' && <SystemStatusPanel />}
    </div>
  );
}
