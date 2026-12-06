import { useRef, useState } from 'react';
import { Label, Button } from '@librechat/client';
import ImageGalleryModal from './ImageGalleryModal';
import { useLocalize } from '~/hooks';

/**
 * Settings > Data & Privacy entry for generated images.
 *
 * The gallery itself is a modal, the same shape as Manage Files, so it lands in
 * the settings surface users already know rather than introducing a new page and
 * navigation before the module has a shape.
 */
export const GeneratedImages = () => {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  return (
    <div className="flex items-center justify-between">
      <Label id="generated-images-label">{localize('com_ui_generated_images')}</Label>
      <Button
        ref={triggerRef}
        variant="outline"
        onClick={() => setOpen(true)}
        aria-labelledby="generated-images-label"
      >
        {localize('com_ui_manage')}
      </Button>
      {open && <ImageGalleryModal open={open} onOpenChange={setOpen} triggerRef={triggerRef} />}
    </div>
  );
};

export default GeneratedImages;
