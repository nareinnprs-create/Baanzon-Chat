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

const CONNECTOR_ICONS: Record<ConnectorProviderId, LucideIcon> = {
  'google-drive': HardDrive,
  gmail: Mail,
  'google-calendar': Calendar,
  slack: MessageSquare,
  notion: FileText,
  github: Github,
  dropbox: FolderOpen,
  linear: CheckSquare,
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
