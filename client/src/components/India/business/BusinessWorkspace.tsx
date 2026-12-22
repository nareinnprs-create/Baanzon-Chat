import { useState } from 'react';
import { BookOpen, MessageCircle, Receipt, Wallet } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import { WorkspaceShell } from '~/components/Workspace';
import ExpensesTab from './ExpensesTab';
import WhatsAppTab from './WhatsAppTab';
import BillingTab from './BillingTab';
import UdhaarTab from './UdhaarTab';

export default function BusinessWorkspace() {
  const [activeTab, setActiveTab] = useState('whatsapp');
  const tabs: WorkspaceTab[] = [
    {
      id: 'whatsapp',
      label: 'WhatsApp Copilot',
      icon: <MessageCircle className="size-3.5" aria-hidden="true" />,
    },
    { id: 'billing', label: 'Billing', icon: <Receipt className="size-3.5" aria-hidden="true" /> },
    { id: 'udhaar', label: 'Udhaar', icon: <BookOpen className="size-3.5" aria-hidden="true" /> },
    {
      id: 'expenses',
      label: 'Expenses & Cashflow',
      icon: <Wallet className="size-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <WorkspaceShell
      title="Business workspace"
      description="WhatsApp copilot, GST billing, udhaar ledger and expense/cashflow tracking for Indian SMEs."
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
