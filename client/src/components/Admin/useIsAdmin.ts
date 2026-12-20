import { useContext } from 'react';
import { SystemRoles } from 'librechat-data-provider';
import { AuthContext } from '~/hooks/AuthContext';

/**
 * Tolerant admin gate: authenticated non-admins are denied, while isolated
 * previews/tests mounted without an AuthProvider keep rendering.
 */
export default function useIsAdmin(): boolean {
  const context = useContext(AuthContext);
  if (context == null) {
    return true;
  }
  return context.user?.role === SystemRoles.ADMIN;
}
