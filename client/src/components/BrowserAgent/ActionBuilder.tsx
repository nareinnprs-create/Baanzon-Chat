import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, Input, Label } from '@librechat/client';
import type { BrowserAction, BrowserActionType } from './types';
import { ACTION_TYPE_LABEL_KEYS, localizeBrowserAgent, localizeBrowserAgentKey } from './labels';
import { buildActionFromFields } from './actions';
import { BROWSER_ACTION_TYPES } from './types';
import useLocalize from '~/hooks/useLocalize';

export interface ActionBuilderProps {
  onAdd: (action: BrowserAction) => void;
  idPrefix?: string;
}

/** Compact builder for adding explicit actions to the next plan. */
export default function ActionBuilder({ onAdd, idPrefix = 'browser-agent' }: ActionBuilderProps) {
  const localize = useLocalize();
  const [actionType, setActionType] = useState<BrowserActionType>('click');
  const [target, setTarget] = useState('');
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);

  const handleAdd = () => {
    const action = buildActionFromFields(actionType, target, value);
    if (!action) {
      setInvalid(true);
      return;
    }
    onAdd(action);
    setTarget('');
    setValue('');
    setInvalid(false);
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border-light bg-surface-primary-alt p-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-action-type`}>
            {localizeBrowserAgent(localize, 'actionTypeLabel')}
          </Label>
          <select
            id={`${idPrefix}-action-type`}
            value={actionType}
            onChange={(event) => {
              setActionType(event.target.value as BrowserActionType);
              setInvalid(false);
            }}
            className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {BROWSER_ACTION_TYPES.map((type) => (
              <option key={type} value={type}>
                {localizeBrowserAgentKey(localize, ACTION_TYPE_LABEL_KEYS[type])}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-action-target`}>
            {localizeBrowserAgent(localize, 'actionTargetLabel')}
          </Label>
          <Input
            id={`${idPrefix}-action-target`}
            value={target}
            onChange={(event) => {
              setTarget(event.target.value);
              setInvalid(false);
            }}
            placeholder={localizeBrowserAgent(localize, 'actionTargetPlaceholder')}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-action-value`}>
            {localizeBrowserAgent(localize, 'actionValueLabel')}
          </Label>
          <Input
            id={`${idPrefix}-action-value`}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setInvalid(false);
            }}
            placeholder={localizeBrowserAgent(localize, 'actionValuePlaceholder')}
          />
        </div>
      </div>
      {invalid ? (
        <p role="alert" className="text-xs text-status-error">
          {localizeBrowserAgent(localize, 'actionInvalid')}
        </p>
      ) : null}
      <div>
        <Button type="button" size="sm" variant="outline" onClick={handleAdd}>
          <Plus className="size-4" aria-hidden="true" />
          {localizeBrowserAgent(localize, 'addStep')}
        </Button>
      </div>
    </div>
  );
}
