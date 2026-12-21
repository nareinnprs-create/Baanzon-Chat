import { Provider } from 'jotai';
import { ImageEditorWorkspace } from '~/components/ImageEditor';

/** Route shell for the Image Editor workspace. The per-mount Jotai store
 *  isolates the editor atoms from the rest of the app. */
export default function ImageEditorRoute() {
  return (
    <Provider>
      <ImageEditorWorkspace />
    </Provider>
  );
}
