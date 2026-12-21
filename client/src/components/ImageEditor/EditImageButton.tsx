import { useState } from 'react';
import { Provider } from 'jotai';
import { Wand2 } from 'lucide-react';
import { Button } from '@librechat/client';
import type { ComponentProps } from 'react';
import type { EditImageButtonSource, ImageEditResponse } from './types';
import { useImageEditorLocalize } from './localize';
import ImageEditDialog from './ImageEditDialog';

export interface EditImageButtonProps {
  source?: EditImageButtonSource | null;
  label?: string;
  onComplete?: (result: ImageEditResponse) => void;
  variant?: ComponentProps<typeof Button>['variant'];
  size?: ComponentProps<typeof Button>['size'];
  className?: string;
  iconOnly?: boolean;
  disabled?: boolean;
}

/**
 * Drop-in trigger for image viewers, artifacts and the composer. Each button
 * owns an isolated Jotai store so concurrent dialogs do not share edits.
 */
export default function EditImageButton({
  source,
  label,
  onComplete,
  variant = 'outline',
  size = 'sm',
  className,
  iconOnly = false,
  disabled = false,
}: EditImageButtonProps) {
  const l = useImageEditorLocalize();
  const [open, setOpen] = useState(false);
  const text = label ?? l('com_ui_image_editor_edit_image');

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={iconOnly ? 'icon' : size}
        className={className}
        disabled={disabled}
        aria-label={iconOnly ? text : undefined}
        onClick={() => setOpen(true)}
      >
        <Wand2 className={iconOnly ? 'size-4' : 'mr-1 size-4'} aria-hidden="true" />
        {!iconOnly && text}
      </Button>
      <Provider>
        <ImageEditDialog
          open={open}
          onOpenChange={setOpen}
          source={source}
          onComplete={onComplete}
        />
      </Provider>
    </>
  );
}
