import { useAtom } from 'jotai';
import { TooltipAnchor } from '@librechat/client';
import { Brain, Code2, Eye, ImagePlus, Pencil, Zap } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { isImageEditRequest, isImageRequest } from '~/utils/imageIntent';
import { imageGenOpenAtom, imageGenPromptAtom } from './ImageGen/state';
import { pickLane } from '~/utils/smartRoute';
import { useLocalize } from '~/hooks';

type IntentSpec = {
  icon: typeof Zap;
  labelKey: TranslationKeys;
  hintKey: TranslationKeys;
  onClick?: () => void;
};

const chipClassName =
  'inline-flex items-center gap-1.5 rounded-full border border-border-light bg-surface-secondary px-2.5 py-1 text-xs font-medium text-text-secondary';
const actionClassName = `${chipClassName} transition-colors hover:border-border-medium hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary`;

/**
 * Quiet read of what Baanzon will do with the draft: an attached photo is read
 * (or edited), an image request opens the image dialog, and the lane the router
 * will pick is named so model routing is visible instead of magic. Renders
 * nothing for a plain balanced chat.
 */
export default function IntentChip({ text, hasImage }: { text: string; hasImage: boolean }) {
  const localize = useLocalize();
  const [, setImageGenOpen] = useAtom(imageGenOpenAtom);
  const [, setImageGenPrompt] = useAtom(imageGenPromptAtom);
  const trimmed = (text ?? '').trim();

  if (!trimmed && !hasImage) {
    return null;
  }

  let spec: IntentSpec | null = null;
  if (hasImage) {
    spec = isImageEditRequest(trimmed)
      ? { icon: Pencil, labelKey: 'com_ui_intent_edit', hintKey: 'com_ui_intent_edit_hint' }
      : { icon: Eye, labelKey: 'com_ui_intent_vision', hintKey: 'com_ui_intent_vision_hint' };
  } else if (isImageRequest(trimmed)) {
    spec = {
      icon: ImagePlus,
      labelKey: 'com_ui_intent_image',
      hintKey: 'com_ui_intent_image_hint',
      onClick: () => {
        setImageGenPrompt(trimmed);
        setImageGenOpen(true);
      },
    };
  } else {
    const lane = pickLane(trimmed, false);
    if (lane === 'fast') {
      spec = { icon: Zap, labelKey: 'com_ui_intent_swift', hintKey: 'com_ui_intent_swift_hint' };
    } else if (lane === 'reasoning') {
      spec = {
        icon: Brain,
        labelKey: 'com_ui_intent_reasoning',
        hintKey: 'com_ui_intent_reasoning_hint',
      };
    } else if (lane === 'coding') {
      spec = { icon: Code2, labelKey: 'com_ui_intent_code', hintKey: 'com_ui_intent_code_hint' };
    }
  }

  if (!spec) {
    return null;
  }

  const Icon = spec.icon;
  const label = localize(spec.labelKey);
  const hint = localize(spec.hintKey);

  return (
    <div className="px-3 pt-2">
      <TooltipAnchor description={hint} aria-label={hint}>
        {spec.onClick ? (
          <button type="button" onClick={spec.onClick} className={actionClassName}>
            <Icon className="size-3.5" aria-hidden="true" />
            {label}
          </button>
        ) : (
          <span className={chipClassName}>
            <Icon className="size-3.5" aria-hidden="true" />
            {label}
          </span>
        )}
      </TooltipAnchor>
    </div>
  );
}
