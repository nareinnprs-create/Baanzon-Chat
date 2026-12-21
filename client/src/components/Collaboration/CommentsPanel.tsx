import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Button, EmptyState, Input, Label, Textarea } from '@librechat/client';
import {
  CheckCircle2,
  CornerDownRight,
  MessageSquare,
  RotateCcw,
  SquareStack,
  Trash2,
} from 'lucide-react';
import type { CollabAnchor, CollabComment } from './types';
import { useCollabSessionContext } from './hooks/useCollabSession';
import { formatCollabTime, getCollabMemberName } from './utils';
import { useCollabLocalize } from './localize';
import { cn } from '~/utils';

type AnchorKindChoice = 'none' | 'message' | 'block';

export interface CommentComposerProps {
  parentId?: string | null;
  defaultAnchor?: CollabAnchor | null;
  onCancelReply?: () => void;
  className?: string;
}

export function CommentComposer({
  parentId = null,
  defaultAnchor = null,
  onCancelReply,
  className,
}: CommentComposerProps) {
  const localize = useCollabLocalize();
  const session = useCollabSessionContext();
  const formId = useId();
  const [body, setBody] = useState('');
  const [anchorKind, setAnchorKind] = useState<AnchorKindChoice>(defaultAnchor?.kind ?? 'none');
  const [anchorTarget, setAnchorTarget] = useState(
    defaultAnchor?.messageId ?? defaultAnchor?.blockId ?? '',
  );
  const [anchorExcerpt, setAnchorExcerpt] = useState(defaultAnchor?.excerpt ?? '');
  const [submitting, setSubmitting] = useState(false);

  const defaultKind = defaultAnchor?.kind ?? 'none';
  const defaultTarget = defaultAnchor?.messageId ?? defaultAnchor?.blockId ?? '';
  const defaultExcerpt = defaultAnchor?.excerpt ?? '';
  useEffect(() => {
    setAnchorKind(defaultKind);
    setAnchorTarget(defaultTarget);
    setAnchorExcerpt(defaultExcerpt);
  }, [defaultKind, defaultTarget, defaultExcerpt]);

  if (!session.canComment) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || submitting) {
      return;
    }
    let anchor: CollabAnchor | null = null;
    const target = anchorTarget.trim();
    if (anchorKind !== 'none' && target) {
      const excerpt = anchorExcerpt.trim();
      anchor =
        anchorKind === 'message'
          ? { kind: 'message', messageId: target }
          : { kind: 'block', blockId: target };
      if (excerpt) {
        anchor.excerpt = excerpt;
      }
    }
    setSubmitting(true);
    const saved = await session.addComment({
      body: trimmed,
      parentId: parentId ?? null,
      anchor,
    });
    setSubmitting(false);
    if (saved) {
      setBody('');
      void session.setPresence('active');
      onCancelReply?.();
    }
  };

  const bodyId = `${formId}-body`;
  const anchorId = `${formId}-anchor`;
  const targetId = `${formId}-target`;
  const excerptId = `${formId}-excerpt`;

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className={cn(
        'flex flex-col gap-2 rounded-xl border border-border-light bg-surface-secondary p-3',
        className,
      )}
      data-testid="collab-comment-composer"
    >
      <Label htmlFor={bodyId} className="text-xs font-medium text-text-primary">
        {localize('com_ui_collab_comment_body_label')}
      </Label>
      <Textarea
        id={bodyId}
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
          if (event.target.value.trim()) {
            void session.setPresence('typing');
          }
        }}
        onBlur={() => void session.setPresence('active')}
        placeholder={localize('com_ui_collab_comment_placeholder')}
        rows={3}
        maxLength={4000}
      />
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={anchorId} className="text-xs text-text-secondary">
            {localize('com_ui_collab_anchor')}
          </Label>
          <select
            id={anchorId}
            value={anchorKind}
            onChange={(event) => setAnchorKind(event.target.value as AnchorKindChoice)}
            className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
          >
            <option value="none">{localize('com_ui_collab_anchor_none')}</option>
            <option value="message">{localize('com_ui_collab_anchor_message')}</option>
            <option value="block">{localize('com_ui_collab_anchor_block')}</option>
          </select>
        </div>
        {anchorKind !== 'none' && (
          <>
            <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
              <Label htmlFor={targetId} className="text-xs text-text-secondary">
                {localize('com_ui_collab_anchor_target')}
              </Label>
              <Input
                id={targetId}
                value={anchorTarget}
                onChange={(event) => setAnchorTarget(event.target.value)}
                placeholder={localize('com_ui_collab_anchor_target_placeholder')}
                maxLength={128}
              />
            </div>
            <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
              <Label htmlFor={excerptId} className="text-xs text-text-secondary">
                {localize('com_ui_collab_anchor_excerpt')}
              </Label>
              <Input
                id={excerptId}
                value={anchorExcerpt}
                onChange={(event) => setAnchorExcerpt(event.target.value)}
                placeholder={localize('com_ui_collab_anchor_excerpt_placeholder')}
                maxLength={500}
              />
            </div>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancelReply && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancelReply}>
            {localize('com_ui_collab_cancel_reply')}
          </Button>
        )}
        <Button
          type="submit"
          variant="default"
          size="sm"
          disabled={submitting || body.trim().length === 0}
        >
          {localize('com_ui_collab_add_comment')}
        </Button>
      </div>
    </form>
  );
}

function AnchorBadge({ anchor }: { anchor: CollabAnchor }) {
  const localize = useCollabLocalize();
  const target = anchor.kind === 'message' ? anchor.messageId : anchor.blockId;
  const Icon = anchor.kind === 'message' ? MessageSquare : SquareStack;
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-border-light bg-surface-tertiary px-2 py-0.5 text-[11px] text-text-secondary">
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">
        {localize(
          anchor.kind === 'message' ? 'com_ui_collab_anchor_message' : 'com_ui_collab_anchor_block',
        )}
        : {target}
        {anchor.excerpt ? ` — “${anchor.excerpt}”` : ''}
      </span>
    </span>
  );
}

interface CommentNodeProps {
  comment: CollabComment;
  childrenByParent: Map<string, CollabComment[]>;
  depth: number;
  replyToId: string | null;
  onReply: (comment: CollabComment | null) => void;
}

function CommentNode({ comment, childrenByParent, depth, replyToId, onReply }: CommentNodeProps) {
  const localize = useCollabLocalize();
  const session = useCollabSessionContext();
  const { room, currentUserId } = session;
  const authorName = getCollabMemberName(room, comment.author, localize, currentUserId);
  const replies = childrenByParent.get(comment.id) ?? [];
  const canDelete = session.canDeleteComment(comment);
  const isReplying = replyToId === comment.id;
  const excerpt = comment.body.length > 40 ? `${comment.body.slice(0, 40)}…` : comment.body;

  return (
    <li
      className="flex flex-col gap-2"
      style={depth > 0 ? { marginLeft: Math.min(depth, 3) * 16 } : undefined}
      data-testid={`collab-comment-${comment.id}`}
    >
      <article
        className={cn(
          'rounded-xl border border-border-light bg-surface-primary p-3',
          comment.resolved && 'opacity-80',
        )}
        aria-label={`${authorName}: ${excerpt}`}
      >
        <header className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-text-primary">{authorName}</span>
          {comment.createdAt && (
            <time dateTime={comment.createdAt} className="text-text-tertiary">
              {formatCollabTime(comment.createdAt)}
            </time>
          )}
          {comment.resolved && (
            <span className="inline-flex items-center gap-1 rounded-full border border-status-success-border bg-status-success-subtle px-2 py-0.5 text-[11px] font-medium text-status-success">
              <CheckCircle2 className="size-3" aria-hidden="true" />
              {localize('com_ui_collab_resolved')}
            </span>
          )}
        </header>
        {comment.anchor && (
          <div className="mb-1.5">
            <AnchorBadge anchor={comment.anchor} />
          </div>
        )}
        <p className="whitespace-pre-wrap break-words text-sm text-text-primary">{comment.body}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {session.canComment && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onReply(isReplying ? null : comment)}
              aria-label={`${localize('com_ui_collab_reply_to', { name: authorName })}`}
            >
              <CornerDownRight className="size-3.5" aria-hidden="true" />
              {localize('com_ui_collab_reply')}
            </Button>
          )}
          {session.canComment && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void session.resolveComment(comment.id, !comment.resolved)}
              aria-label={`${localize(comment.resolved ? 'com_ui_collab_reopen' : 'com_ui_collab_resolve')}: ${excerpt}`}
            >
              {comment.resolved ? (
                <RotateCcw className="size-3.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
              )}
              {localize(comment.resolved ? 'com_ui_collab_reopen' : 'com_ui_collab_resolve')}
            </Button>
          )}
          {canDelete && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void session.deleteComment(comment.id)}
              aria-label={`${localize('com_ui_collab_delete_comment')}: ${excerpt}`}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              {localize('com_ui_collab_delete_comment')}
            </Button>
          )}
        </div>
      </article>
      {isReplying && (
        <CommentComposer
          parentId={comment.id}
          onCancelReply={() => onReply(null)}
          className="ml-4"
        />
      )}
      {replies.length > 0 && (
        <ul className="flex flex-col gap-2">
          {replies.map((reply) => (
            <CommentNode
              key={reply.id}
              comment={reply}
              childrenByParent={childrenByParent}
              depth={depth + 1}
              replyToId={replyToId}
              onReply={onReply}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export interface CommentsPanelProps {
  defaultAnchor?: CollabAnchor | null;
  className?: string;
}

export default function CommentsPanel({ defaultAnchor = null, className }: CommentsPanelProps) {
  const localize = useCollabLocalize();
  const session = useCollabSessionContext();
  const [replyToId, setReplyToId] = useState<string | null>(null);

  const { roots, childrenByParent } = useMemo(() => {
    const ids = new Set(session.comments.map((comment) => comment.id));
    const map = new Map<string, CollabComment[]>();
    const rootComments: CollabComment[] = [];
    for (const comment of session.comments) {
      if (comment.parentId && ids.has(comment.parentId)) {
        const list = map.get(comment.parentId) ?? [];
        list.push(comment);
        map.set(comment.parentId, list);
      } else {
        rootComments.push(comment);
      }
    }
    return { roots: rootComments, childrenByParent: map };
  }, [session.comments]);

  return (
    <section
      aria-label={localize('com_ui_collab_comments')}
      className={cn('flex flex-col gap-4', className)}
      data-testid="collab-comments-panel"
    >
      {session.canComment ? (
        <CommentComposer defaultAnchor={defaultAnchor} />
      ) : (
        <p className="text-xs text-text-secondary">{localize('com_ui_collab_view_only')}</p>
      )}

      {roots.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={localize('com_ui_collab_comments_empty')}
          description={localize('com_ui_collab_comments_empty_description')}
        />
      ) : (
        <ul className="flex flex-col gap-3" aria-label={localize('com_ui_collab_comments')}>
          {roots.map((comment) => (
            <CommentNode
              key={comment.id}
              comment={comment}
              childrenByParent={childrenByParent}
              depth={0}
              replyToId={replyToId}
              onReply={(target) => setReplyToId(target ? target.id : null)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
