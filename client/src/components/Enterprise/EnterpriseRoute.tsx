import EnterpriseManagement from './EnterpriseManagement';
import { useIsAdmin } from '../Admin';

export default function EnterpriseRoute() {
  const isAdmin = useIsAdmin();
  if (!isAdmin) {
    return null;
  }
  return <EnterpriseManagement />;
}
