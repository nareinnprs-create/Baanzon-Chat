/* eslint-disable i18next/no-literal-string -- static specimen catalogue for developers */
import { useId, type ReactNode } from 'react';
import { Bell, Check, Inbox, Search, Settings, Sparkles, Trash2 } from 'lucide-react';
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  Tag,
  Textarea,
  cn,
  useLocalize,
} from '@librechat/client';

/** Section frame: one h2 per catalogue block, linked with aria-labelledby. */
function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const headingId = `${id}-heading`;
  return (
    <section
      aria-labelledby={headingId}
      className="rounded-surface border border-border-light bg-surface-primary p-4 shadow-card sm:p-6"
    >
      <header className="mb-4">
        <h2 id={headingId} className="text-h2 text-text-primary">
          {title}
        </h2>
        {description != null && (
          <p className="mt-1 text-body-sm text-text-secondary">{description}</p>
        )}
      </header>
      {children}
    </section>
  );
}

function TokenLabel({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-md bg-surface-secondary px-1.5 py-0.5 font-mono text-caption text-text-secondary">
      {children}
    </code>
  );
}

const SURFACE_SWATCHES = [
  { name: 'surface-primary', swatch: 'bg-surface-primary' },
  { name: 'surface-secondary', swatch: 'bg-surface-secondary' },
  { name: 'surface-tertiary', swatch: 'bg-surface-tertiary' },
  { name: 'surface-dialog', swatch: 'bg-surface-dialog' },
  { name: 'surface-inverted', swatch: 'bg-surface-inverted' },
  { name: 'surface-submit', swatch: 'bg-surface-submit' },
  { name: 'surface-destructive', swatch: 'bg-surface-destructive' },
];

const TEXT_SWATCHES = [
  { name: 'text-primary', swatch: 'text-text-primary' },
  { name: 'text-secondary', swatch: 'text-text-secondary' },
  { name: 'text-muted', swatch: 'text-text-muted' },
  { name: 'text-inverted', swatch: 'text-text-inverted' },
  { name: 'link', swatch: 'text-link' },
  { name: 'accent-primary', swatch: 'text-accent-primary' },
];

const BORDER_SWATCHES = [
  { name: 'border-light', swatch: 'border-border-light' },
  { name: 'border-medium', swatch: 'border-border-medium' },
  { name: 'border-heavy', swatch: 'border-border-heavy' },
  { name: 'border-destructive', swatch: 'border-border-destructive' },
];

const STATUS_SWATCHES = [
  { name: 'success', swatch: 'bg-status-success', subtle: 'bg-status-success-subtle' },
  { name: 'info', swatch: 'bg-status-info', subtle: 'bg-status-info-subtle' },
  { name: 'warning', swatch: 'bg-status-warning', subtle: 'bg-status-warning-subtle' },
  { name: 'error', swatch: 'bg-status-error', subtle: 'bg-status-error-subtle' },
  { name: 'neutral', swatch: 'bg-status-neutral', subtle: 'bg-status-neutral-subtle' },
];

const TYPE_SPECIMENS = [
  { token: 'text-display', className: 'text-display', sample: 'Display' },
  { token: 'text-h1', className: 'text-h1', sample: 'Heading one' },
  { token: 'text-h2', className: 'text-h2', sample: 'Heading two' },
  { token: 'text-h3', className: 'text-h3', sample: 'Heading three' },
  { token: 'text-body', className: 'text-body', sample: 'Body copy for paragraphs and messages.' },
  {
    token: 'text-body-sm',
    className: 'text-body-sm',
    sample: 'Secondary body copy for supporting detail and controls.',
  },
  { token: 'text-caption', className: 'text-caption', sample: 'Caption and metadata' },
];

const SPACE_TOKENS = [
  { token: '2xs', size: 'size-2xs', value: '4px' },
  { token: 'xs', size: 'size-xs', value: '8px' },
  { token: 'sm', size: 'size-sm', value: '12px' },
  { token: 'md', size: 'size-md', value: '16px' },
  { token: 'lg', size: 'size-lg', value: '24px' },
  { token: 'xl', size: 'size-xl', value: '32px' },
  { token: '2xl', size: 'size-2xl', value: '48px' },
  { token: '3xl', size: 'size-3xl', value: '64px' },
];

const RADIUS_TOKENS = [
  { token: 'rounded-sm', className: 'rounded-sm', value: '8px' },
  { token: 'rounded-md', className: 'rounded-md', value: '10px' },
  { token: 'rounded-lg', className: 'rounded-lg', value: '12px' },
  { token: 'rounded-surface', className: 'rounded-surface', value: '16px' },
  { token: 'rounded-surface-lg', className: 'rounded-surface-lg', value: '20px' },
  { token: 'rounded-pill', className: 'rounded-pill', value: 'full' },
];

const ELEVATION_TOKENS = [
  { token: 'shadow-card', className: 'shadow-card', use: 'Resting cards and panels' },
  { token: 'shadow-popover', className: 'shadow-popover', use: 'Menus, popovers, dropdowns' },
  { token: 'shadow-dialog', className: 'shadow-dialog', use: 'Modals and dialogs' },
];

const MOTION_TOKENS = [
  { token: 'duration-fast', className: 'duration-fast' },
  { token: 'duration-med', className: 'duration-med' },
  { token: 'duration-slow', className: 'duration-slow' },
];

const ICON_SIZES = [
  { className: 'size-4', label: '16px' },
  { className: 'size-5', label: '20px' },
  { className: 'size-6', label: '24px' },
  { className: 'size-7', label: '28px' },
  { className: 'size-8', label: '32px' },
];

export default function UiKitView() {
  const localize = useLocalize();
  const t = (key: string, fallback: string) => localize(key, { defaultValue: fallback });

  const emailId = useId();
  const workspaceId = useId();
  const workspaceErrorId = `${workspaceId}-error`;
  const notesId = useId();
  const planId = useId();
  const disabledId = useId();

  return (
    <main
      data-testid="ui-kit-view"
      className="min-h-full w-full overflow-x-hidden bg-surface-primary px-4 py-6 text-text-primary sm:px-6 lg:px-8"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-lg">
        <header>
          <p className="text-caption uppercase tracking-wide text-text-secondary">Baanzon Chat</p>
          <h1 className="mt-1 text-h1 text-text-primary">{t('com_ui_kit_title', 'UI Kit')}</h1>
          <p className="mt-2 max-w-2xl text-body text-text-secondary">
            {t(
              'com_ui_kit_subtitle',
              'Shared primitives, semantic tokens and states. Every specimen below uses theme roles only, so it follows light, dark and high-contrast modes.',
            )}
          </p>
        </header>

        <Section
          id="buttons"
          title={t('com_ui_kit_buttons', 'Buttons')}
          description="Shared Button primitive — variants, sizes and disabled/loading states."
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button>Primary action</Button>
            <Button variant="submit">Submit</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="subtle">Subtle</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Delete</Button>
            <Button variant="link">Link action</Button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button size="sm">Small</Button>
            <Button size="default">Default</Button>
            <Button size="lg">Large</Button>
            <Button size="icon" aria-label="Settings">
              <Settings className="size-4" aria-hidden="true" />
            </Button>
            <Button variant="outline" disabled>
              Disabled
            </Button>
            <Button variant="outline" disabled aria-busy="true">
              <Spinner className="size-4" aria-hidden="true" />
              Saving…
            </Button>
          </div>
        </Section>

        <Section
          id="inputs"
          title={t('com_ui_kit_inputs', 'Inputs and selects')}
          description="Labelled fields with default, error and disabled states."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={emailId}>Email address</Label>
              <Input id={emailId} type="email" placeholder="you@example.com" autoComplete="email" />
              <p className="text-caption text-text-secondary">
                We only use this for account notices.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={workspaceId}>Workspace name</Label>
              <Input
                id={workspaceId}
                type="text"
                defaultValue="!"
                aria-invalid="true"
                aria-describedby={workspaceErrorId}
                className="border-border-destructive"
              />
              <p id={workspaceErrorId} className="text-caption text-text-destructive">
                Use at least three characters.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={notesId}>Notes</Label>
              <Textarea id={notesId} placeholder="Add context for your team…" />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={disabledId}>Disabled field</Label>
              <Input id={disabledId} type="text" defaultValue="Read only" disabled />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={planId}>Plan</Label>
              <Select defaultValue="pro">
                <SelectTrigger id={planId} aria-label="Plan">
                  <SelectValue placeholder="Choose a plan" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="free">Free</SelectItem>
                  <SelectItem value="pro">Pro</SelectItem>
                  <SelectItem value="enterprise">Enterprise</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </Section>

        <Section
          id="badges"
          title={t('com_ui_kit_badges', 'Badges and chips')}
          description="Status tones always pair colour with a text label."
        >
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="neutral">Neutral</Chip>
            <Chip tone="info">Info</Chip>
            <Chip tone="success">Success</Chip>
            <Chip tone="warning">Warning</Chip>
            <Chip tone="error">Error</Chip>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Tag label="Neutral tag" variant="neutral" />
            <Tag label="Info tag" variant="info" />
            <Tag label="Success tag" variant="success" />
            <Tag label="Warning tag" variant="warning" />
            <Tag label="Error tag" variant="error" />
          </div>
        </Section>

        <Section
          id="cards"
          title={t('com_ui_kit_cards', 'Cards and elevation')}
          description="Depth tiers: card for resting surfaces, popover for menus, dialog for modals."
        >
          <div className="grid gap-4 sm:grid-cols-3">
            {ELEVATION_TOKENS.map((tier) => (
              <div
                key={tier.token}
                className={cn(
                  'rounded-surface border border-border-light bg-surface-primary p-4',
                  tier.className,
                )}
              >
                <TokenLabel>{tier.token}</TokenLabel>
                <h3 className="mt-2 text-h3 text-text-primary">Card title</h3>
                <p className="mt-1 text-body-sm text-text-secondary">{tier.use}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section
          id="overlays"
          title={t('com_ui_kit_overlays', 'Dialogs and popovers')}
          description="Focus-trapped overlays built on the shared Radix wrappers."
        >
          <div className="flex flex-wrap items-center gap-2">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">Open dialog preview</Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle className="text-h3 text-text-primary">Dialog title</DialogTitle>
                  <DialogDescription className="text-body-sm text-text-secondary">
                    Dialogs trap focus, close on Escape and restore focus to the trigger.
                  </DialogDescription>
                </DialogHeader>
                <div className="px-6">
                  <p className="text-body-sm text-text-primary">
                    Body content sits on the dialog surface token.
                  </p>
                </div>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button>Confirm</Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">Open menu preview</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuItem>
                  <Settings className="size-4" aria-hidden="true" />
                  Settings
                </DropdownMenuItem>
                <DropdownMenuItem>
                  <Bell className="size-4" aria-hidden="true" />
                  Notifications
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-text-destructive">
                  <Trash2 className="size-4" aria-hidden="true" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </Section>

        <Section
          id="states"
          title={t('com_ui_kit_states', 'Empty, loading and error states')}
          description="Every async surface has an explicit loading, empty, error and success state."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <EmptyState
              icon={Inbox}
              title="No items yet"
              description="Create your first item to see it listed here."
              action={
                <Button size="sm" variant="outline">
                  Create item
                </Button>
              }
            />

            <div className="flex flex-col gap-3 rounded-lg border border-border-light p-4">
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 text-body-sm text-text-secondary"
              >
                <Spinner className="size-4" aria-hidden="true" />
                Loading…
              </div>
              <div className="flex flex-col gap-2" aria-hidden="true">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <Alert variant="info" role="status">
              <span className="text-body-sm">Info: background jobs finish in a few minutes.</span>
            </Alert>
            <Alert variant="success" role="status">
              <span className="text-body-sm">Success: changes saved.</span>
            </Alert>
            <Alert variant="warning" role="status">
              <span className="text-body-sm">Warning: usage is near the plan limit.</span>
            </Alert>
            <Alert variant="error" role="alert">
              <span className="text-body-sm">
                Error: the request failed. Check your connection and retry.
              </span>
            </Alert>
          </div>
        </Section>

        <Section
          id="typography"
          title={t('com_ui_kit_typography', 'Typography scale')}
          description="Rem-based type tokens from --type-*; weights and leading ship with each utility."
        >
          <ul className="flex flex-col divide-y divide-border-light">
            {TYPE_SPECIMENS.map((item) => (
              <li
                key={item.token}
                className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
              >
                <span className={cn('min-w-0 break-words text-text-primary', item.className)}>
                  {item.sample}
                </span>
                <TokenLabel>{item.token}</TokenLabel>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          id="colors"
          title={t('com_ui_kit_colors', 'Color tokens')}
          description="Semantic roles only — never raw palette utilities or hex values."
        >
          <div className="flex flex-col gap-5">
            <div>
              <h3 className="mb-2 text-h3 text-text-primary">Surfaces</h3>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {SURFACE_SWATCHES.map((item) => (
                  <li key={item.name} className="flex flex-col gap-1.5">
                    <span
                      className={cn('h-10 rounded-md border border-border-light', item.swatch)}
                      aria-hidden="true"
                    />
                    <TokenLabel>{item.name}</TokenLabel>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="mb-2 text-h3 text-text-primary">Text and accent</h3>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {TEXT_SWATCHES.map((item) => (
                  <li
                    key={item.name}
                    className="flex items-center justify-between gap-2 rounded-md border border-border-light bg-surface-primary px-3 py-2"
                  >
                    <span className={cn('text-h3', item.swatch)} aria-hidden="true">
                      Aa
                    </span>
                    <TokenLabel>{item.name}</TokenLabel>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="mb-2 text-h3 text-text-primary">Borders</h3>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {BORDER_SWATCHES.map((item) => (
                  <li key={item.name} className="flex flex-col gap-1.5">
                    <span
                      className={cn('h-10 rounded-md border-2 bg-surface-primary', item.swatch)}
                      aria-hidden="true"
                    />
                    <TokenLabel>{item.name}</TokenLabel>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="mb-2 text-h3 text-text-primary">Status</h3>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {STATUS_SWATCHES.map((item) => (
                  <li key={item.name} className="flex flex-col gap-1.5">
                    <span
                      className={cn(
                        'flex h-10 items-center justify-center rounded-md border border-border-light',
                        item.subtle,
                      )}
                      aria-hidden="true"
                    >
                      <span className={cn('size-3 rounded-pill', item.swatch)} />
                    </span>
                    <TokenLabel>status-{item.name}</TokenLabel>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Section>

        <Section
          id="spacing"
          title={t('com_ui_kit_spacing', 'Spacing scale')}
          description="4px grid tiers exposed as gap-*, p-* and size-* utilities."
        >
          <ul className="flex flex-wrap items-end gap-4">
            {SPACE_TOKENS.map((item) => (
              <li key={item.token} className="flex flex-col items-start gap-1.5">
                <span
                  className={cn('rounded-sm bg-accent-primary', item.size)}
                  aria-hidden="true"
                />
                <TokenLabel>{item.token}</TokenLabel>
                <span className="text-caption text-text-secondary">{item.value}</span>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          id="radius"
          title={t('com_ui_kit_radius', 'Radius scale')}
          description="Control, surface and pill radii shared by primitives and feature surfaces."
        >
          <ul className="flex flex-wrap items-end gap-4">
            {RADIUS_TOKENS.map((item) => (
              <li key={item.token} className="flex flex-col items-start gap-1.5">
                <span
                  className={cn(
                    'size-16 border border-border-medium bg-surface-secondary',
                    item.className,
                  )}
                  aria-hidden="true"
                />
                <TokenLabel>{item.token}</TokenLabel>
                <span className="text-caption text-text-secondary">{item.value}</span>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          id="motion"
          title={t('com_ui_kit_motion', 'Motion')}
          description="Duration and easing tokens; all durations collapse under prefers-reduced-motion."
        >
          <div className="flex flex-wrap items-center gap-3">
            {MOTION_TOKENS.map((item) => (
              <button
                key={item.token}
                type="button"
                className={cn(
                  'flex h-16 w-36 items-center justify-center rounded-lg border border-border-light bg-surface-secondary text-body-sm text-text-primary transition-colors ease-standard hover:bg-surface-hover focus-visible:bg-surface-hover',
                  item.className,
                )}
              >
                <TokenLabel>{item.token}</TokenLabel>
              </button>
            ))}
          </div>
          <p className="mt-3 text-caption text-text-secondary">
            Easing tokens: <TokenLabel>ease-standard</TokenLabel>{' '}
            <TokenLabel>ease-enter</TokenLabel> <TokenLabel>ease-exit</TokenLabel>
          </p>
        </Section>

        <Section
          id="icons"
          title={t('com_ui_kit_icons', 'Icons')}
          description="lucide-react at 16–32px; decorative icons are aria-hidden and paired with text."
        >
          <ul className="flex flex-wrap items-end gap-6">
            {ICON_SIZES.map((item) => (
              <li key={item.className} className="flex flex-col items-center gap-2">
                <div className="flex items-center gap-2 text-text-primary">
                  <Search className={cn(item.className)} aria-hidden="true" />
                  <Check className={cn(item.className)} aria-hidden="true" />
                  <Sparkles className={cn(item.className)} aria-hidden="true" />
                </div>
                <span className="text-caption text-text-secondary">{item.label}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </main>
  );
}
