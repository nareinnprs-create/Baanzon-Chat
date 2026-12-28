import {
  Calendar,
  CheckSquare,
  FileText,
  FolderOpen,
  Github,
  HardDrive,
  Mail,
  MessageSquare,
  Plug,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ConnectorProviderId } from './types';

const CONNECTOR_ICONS: Record<string, LucideIcon> = {
  'google-drive': HardDrive,
  gmail: Mail,
  'google-calendar': Calendar,
  slack: MessageSquare,
  notion: FileText,
  github: Github,
  dropbox: FolderOpen,
  linear: CheckSquare,
  outlook: Mail,
  'microsoft-teams': MessageSquare,
  onedrive: FolderOpen,
  jira: CheckSquare,
  confluence: FileText,
  asana: CheckSquare,
  trello: CheckSquare,
  clickup: CheckSquare,
  airtable: FolderOpen,
  hubspot: MessageSquare,
  salesforce: MessageSquare,
  zendesk: MessageSquare,
  intercom: MessageSquare,
  stripe: Plug,
  shopify: Plug,
  zoom: Calendar,
  discord: MessageSquare,
  figma: FileText,
  miro: FileText,
  box: FolderOpen,
  gitlab: Github,
  bitbucket: Github,
  'azure-devops': Github,
  todoist: CheckSquare,
};

export function ConnectorIcon({
  provider,
  className,
}: {
  provider: ConnectorProviderId;
  className?: string;
}) {
  const Icon = CONNECTOR_ICONS[provider] ?? Plug;
  return <Icon className={className} aria-hidden="true" />;
}
