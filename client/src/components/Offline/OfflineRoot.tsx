import { useLocation } from 'react-router-dom';
import ShareTargetHandler from './ShareTargetHandler';
import CameraScanButton from './CameraScanButton';
import InstallPrompt from './InstallPrompt';
import OfflineBanner from './OfflineBanner';
import { useLowDataMode } from './lowData';

/**
 * Single mount point for the offline/low-data UX. Applies low-data mode to the
 * document and renders the connectivity banner, share-target landing strip and
 * install prompt. Parent wires this once inside the authenticated layout.
 */
export default function OfflineRoot() {
  const location = useLocation();
  useLowDataMode();
  /** `/share` renders its own ShareTargetRoute; avoid a duplicate strip there. */
  const onShareRoute = location.pathname.replace(/\/+$/, '') === '/share';
  return (
    <>
      <OfflineBanner />
      {!onShareRoute && <ShareTargetHandler />}
      <InstallPrompt />
    </>
  );
}

export { CameraScanButton };
