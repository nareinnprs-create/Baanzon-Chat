import {
  BadgeCheck,
  BookOpenCheck,
  Bot,
  Briefcase,
  Cable,
  CalendarDays,
  Code2,
  Cpu,
  FileText,
  GraduationCap,
  Headphones,
  Image as ImageIcon,
  IndianRupee,
  Languages,
  LayoutTemplate,
  ListChecks,
  MessageCircle,
  Mic,
  Microscope,
  PanelsTopLeft,
  Plug,
  Rocket,
  ScanText,
  ShieldCheck,
  Stethoscope,
  Store,
  Table2,
  Users,
  WifiOff,
  Workflow,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';

const ICONS: Record<string, LucideIcon> = {
  BadgeCheck,
  BookOpenCheck,
  Bot,
  Briefcase,
  Cable,
  CalendarDays,
  Code2,
  Cpu,
  FileText,
  GraduationCap,
  Headphones,
  Image: ImageIcon,
  IndianRupee,
  Languages,
  LayoutTemplate,
  ListChecks,
  MessageCircle,
  Mic,
  Microscope,
  PanelsTopLeft,
  Plug,
  Rocket,
  ScanText,
  ShieldCheck,
  Stethoscope,
  Store,
  Table2,
  Users,
  WifiOff,
  Workflow,
  Wrench,
};

export function getChatFirstIcon(name: string): LucideIcon {
  return ICONS[name] ?? Wrench;
}

export function localizeOrFallback(
  localize: (key: TranslationKeys) => string,
  key: string,
  fallback: string,
): string {
  const value = localize(key as TranslationKeys);
  return value === key ? fallback : value;
}

/** True when a slash result is waiting for explicit approve/reject before side effects. */
export function isApprovalPendingResult(
  result:
    | {
        pendingApproval?: boolean;
        approval?: unknown;
      }
    | null
    | undefined,
): boolean {
  if (result == null) {
    return false;
  }
  if (result.pendingApproval === true) {
    return true;
  }
  const approval = result.approval as { pending?: unknown; status?: unknown } | null | undefined;
  return approval?.pending === true || approval?.status === 'pending';
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Opens a print-ready window for exported conversation markdown. */
export function printMarkdownDocument(title: string, markdown: string): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    return false;
  }
  printWindow.opener = null;
  const body = `<pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(markdown)}</pre>`;
  printWindow.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body>${body}<script>window.onload = function () { window.print(); };</script></body></html>`,
  );
  printWindow.document.close();
  return true;
}

export const CATEGORY_LABELS: Record<string, { key: string; fallback: string }> = {
  study: { key: 'com_ui_tools_hub_category_study', fallback: 'Study' },
  create: { key: 'com_ui_tools_hub_category_create', fallback: 'Create' },
  research: { key: 'com_ui_tools_hub_category_research', fallback: 'Research' },
  work: { key: 'com_ui_tools_hub_category_work', fallback: 'Work' },
  connect: { key: 'com_ui_tools_hub_category_connect', fallback: 'Connect' },
  build: { key: 'com_ui_tools_hub_category_build', fallback: 'Build' },
  india: { key: 'com_ui_tools_hub_category_india', fallback: 'India & role workspaces' },
};
