import {
  Bot,
  Briefcase,
  Code2,
  Cpu,
  FileText,
  GraduationCap,
  Headphones,
  Image as ImageIcon,
  ListChecks,
  Mic,
  Microscope,
  PanelsTopLeft,
  Plug,
  Stethoscope,
  Store,
  Table2,
  Users,
  Workflow,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';

const ICONS: Record<string, LucideIcon> = {
  Bot,
  Briefcase,
  Code2,
  Cpu,
  FileText,
  GraduationCap,
  Headphones,
  Image: ImageIcon,
  ListChecks,
  Mic,
  Microscope,
  PanelsTopLeft,
  Plug,
  Stethoscope,
  Store,
  Table2,
  Users,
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

export const CATEGORY_LABELS: Record<string, { key: string; fallback: string }> = {
  study: { key: 'com_ui_tools_hub_category_study', fallback: 'Study' },
  create: { key: 'com_ui_tools_hub_category_create', fallback: 'Create' },
  research: { key: 'com_ui_tools_hub_category_research', fallback: 'Research' },
  work: { key: 'com_ui_tools_hub_category_work', fallback: 'Work' },
  connect: { key: 'com_ui_tools_hub_category_connect', fallback: 'Connect' },
  build: { key: 'com_ui_tools_hub_category_build', fallback: 'Build' },
};
