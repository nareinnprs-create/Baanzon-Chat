# Diya Voice ↔ Chat Bridge (V2)

Owned wiring for `useDiyaChatTurn`, chat bridge helpers, visual chat route, and
HTTP voice-turn metering.

## Config keys (`baanzon.yaml` → `diya:`)

| Key                        | Default  | Purpose                                                               |
| -------------------------- | -------- | --------------------------------------------------------------------- |
| `diya.enabled`             | `true`   | Master switch for `/api/diya/turn`                                    |
| `diya.replyTimeoutMs`      | `180000` | Client/server wait for a chat-backed reply                            |
| `diya.clientTurnTimeoutMs` | `180000` | Client utterance abort in `useDiyaVoice` (aligned with reply timeout) |
| `diya.upstreamTimeoutMs`   | `30000`  | Per-upstream request timeout in `/api/diya/turn`                      |
| `diya.maxSpokenChars`      | `600`    | Spoken-summary cap for long chat replies                              |

Client constants mirror these in `client/src/hooks/Chat/diyaChatBridge.ts`
(`DIYA_CHAT_REPLY_TIMEOUT_MS`, `DIYA_CLIENT_TURN_TIMEOUT_MS`,
`DIYA_SPOKEN_MAX_CHARS`).

## V1 wiring snippets

`useDiyaChatTurn(options?)` still returns a `VoiceTurnFn` (pass directly as
`turn`), with extra methods attached.

```ts
const chatTurn = useDiyaChatTurn({
  onEvent: (event) => {
    // event types: user | assistant-delta | tool | pending-action |
    // handoff | conversation | final | aborted
    if (event.type === 'assistant-delta') {
      // update a streaming assistant transcript line
    }
    if (event.type === 'tool') {
      // show tool progress on the orb/transcript
    }
    if (event.type === 'handoff') {
      // open/navigate event.route, or show event.prompt
    }
    if (event.type === 'conversation') {
      // optional: reflect event.conversationId in the session header
    }
  },
  replyTimeoutMs: 180000,
  maxSpokenChars: 600,
});
```

- `useDiyaVoice` now uses `DIYA_TURN_TIMEOUT_MS` (180s, aligned with
  `DIYA_CHAT_REPLY_TIMEOUT_MS` / `diya.clientTurnTimeoutMs`), with an optional
  per-session `turnTimeoutMs` override. Long agent/tool runs are no longer cut
  off at 45s.
- Session end:
  `chatTurn.getSessionSummary(voice.transcripts, language)` returns a
  localized `{ summary, actionItems, language, conversationId }`.
- Pending HITL action handoff: `chatTurn.getPendingAction()` and
  `chatTurn.getConversationId()` expose what remains for "Continue in chat".

## Event-driven bridge

`useDiyaChatTurn` subscribes through `ChatContext.subscribeMessages` (query
cache updates written by the SSE step/delta/final handlers) and the
`pendingApprovalActionFamily` Jotai atom. When a provider lacks
`subscribeMessages`, it falls back to a 500ms polling loop.

## HITL

- Tool approval pause → spoken localized prompt (en/hi/ta/ur/bn).
- Next utterance maps yes/no (en/hi/ta/ur/bn) to approve/reject decisions and
  calls the existing `useSubmitToolApprovalMutation` resume path.
- Ask-user-question pauses read the question and submit the spoken answer
  through `useSubmitAskAnswerMutation` (batched questions are asked in order).
- Ambiguous/uncertain speech re-asks; nothing is auto-approved.
- A timeout or barge-in while a pause is live leaves the pending action in
  chat (no abort/auto-approve) for handoff.

## Visual turns

`POST /api/voice/live/turn` is conversation-backed:

- accepts optional `conversationId`; verifies ownership + tenant isolation
  (`getConvo` scoped to user and tenant);
- creates a `Voice chat` conversation when none is supplied and returns
  `conversationId` (and reply `language`);
- loads persisted history plus chat memory/personalization; temporary chats
  keep the memory exclusion;
- persists user + assistant messages back to the conversation;
- enforces frame size/type/dimension limits, per-tenant rate limit, and daily
  voice quota;
- charges voice seconds (`chargeTextTurn`) and tokens (`recordVoiceTokens`).

`useDiyaChatTurn` passes the current chat `conversationId` and invalidates the
messages/conversation queries when the turn persists.

## Feature reach

`resolveVoiceFeatureHandoff(text, language)` maps voice intents:

| Feature                                  | Path                                                 |
| ---------------------------------------- | ---------------------------------------------------- |
| Deep Research / Workflows / Canvas / MCP | chat-first tools (normal chat turn)                  |
| Attachments / Skills / Artifacts         | explicit handoff event with route + localized prompt |

## Metering parity

Both `/api/diya/turn` (including greeting fast-path) and
`/api/voice/live/turn` check `voiceQuotaRemaining` and charge
`chargeTextTurn` + `recordVoiceTokens` against the shared voice usage store and
entitlement enforcer.
