import { useState } from 'react';
import { Button, useToastContext } from '@librechat/client';
import { MARKETPLACE_LABELS as L } from './labels';
import { marketplaceApi } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * Publish/unpublish toggle for a skill. Publishing submits the skill to the
 * marketplace moderation queue; unpublishing withdraws it from the gallery.
 */
export default function PublishSkillButton({
  skillId,
  initiallyPublished = false,
}: {
  skillId: string;
  initiallyPublished?: boolean;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [published, setPublished] = useState(initiallyPublished);
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    setBusy(true);
    try {
      if (published) {
        await marketplaceApi.unpublishSkill(skillId);
        setPublished(false);
      } else {
        await marketplaceApi.publishSkill(skillId);
        setPublished(true);
      }
      showToast({ status: 'success', message: localize(L.actionSucceeded) });
    } catch (error) {
      const message =
        (error as { response?: { data?: { error?: string } } } | undefined)?.response?.data
          ?.error ?? localize(L.actionFailed);
      showToast({ status: 'error', message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={busy}
      aria-pressed={published}
      onClick={() => void toggle()}
    >
      {published ? localize(L.unpublish) : localize(L.publish)}
    </Button>
  );
}
