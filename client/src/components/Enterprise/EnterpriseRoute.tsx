import { Navigate } from 'react-router-dom';
import EnterpriseManagement from './EnterpriseManagement';
import { useIsAdmin } from '../Admin';

export default function EnterpriseRoute() {
  const isAdmin = useIsAdmin();
  if (!isAdmin) {
    return <Navigate to="/c/new" replace />;
  }
  return <EnterpriseManagement />;
}
