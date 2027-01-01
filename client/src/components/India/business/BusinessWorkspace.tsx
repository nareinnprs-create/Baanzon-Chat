import { useState } from 'react';
import { BookOpen, MessageCircle, Receipt, Wallet } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { WorkspaceShell } from '~/components/Workspace';
import ExpensesTab from './ExpensesTab';
import WhatsAppTab from './WhatsAppTab';
import { useLocalize } from '~/hooks';
import BillingTab from './BillingTab';
import UdhaarTab from './UdhaarTab';

export default function BusinessWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [activeTab, setActiveTab] = useState('whatsapp');
  const tabs: WorkspaceTab[] = [
    {
      id: 'whatsapp',
      label: l('com_ui_india_business_whatsapp_copilot', 'WhatsApp Copilot'),
      icon: <MessageCircle className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'billing',
      label: l('com_ui_india_business_billing', 'Billing'),
      icon: <Receipt className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'udhaar',
      label: l('com_ui_india_business_udhaar', 'Udhaar'),
      icon: <BookOpen className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'expenses',
      label: l('com_ui_india_business_expenses_cashflow', 'Expenses & Cashflow'),
      icon: <Wallet className="size-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <WorkspaceShell
      title={l('com_ui_india_business_business_workspace', 'Business workspace')}
      description={l(
        'com_ui_india_business_business_workspace_description',
        'WhatsApp copilot, GST billing, udhaar ledger and expense/cashflow tracking for Indian SMEs.',
      )}
      icon={<Receipt className="size-4" aria-hidden="true" />}
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      <div className="p-4 sm:p-6">
        {activeTab === 'whatsapp' ? <WhatsAppTab /> : null}
        {activeTab === 'billing' ? <BillingTab /> : null}
        {activeTab === 'udhaar' ? <UdhaarTab /> : null}
        {activeTab === 'expenses' ? <ExpensesTab /> : null}
      </div>
    </WorkspaceShell>
  );
}
