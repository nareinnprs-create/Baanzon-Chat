# Wave 5 — Data Lab & Canvas/Artifacts polish

Date: 2026-12-26. Scope: C11 (Data Lab) and C12 (Canvas / Artifacts) follow-up
items from `docs/batch5-depth-status.md`.

## C11 — Data Lab

### Delivered

- **Python UI**: `client/src/components/DataLab/PythonPanel.tsx` adds a Python
  snippet textarea, Run button, stdout/stderr output, exit-code/timed-out/
  truncated notices, and explicit handling for the server's
  `503 { code: "NOT_CONFIGURED" }` response. It posts to the existing
  `POST /api/datalab/python` through `dataService.runDataLabPython` with the
  current table embedded in the request.
- **Shared-view import**: `GET /api/datalab/shared/:token` still loads a
  read-only snapshot, but `DataLabRoute` now passes the shared view name through
  `DataLabInitialView.name`. `DataLabView` shows a read-only indicator and an
  **Import as editable view** action that pre-fills `SaveViewDialog` with the
  shared name and creates a new owner-scoped saved view via
  `POST /api/datalab/dashboards` (copying table, filters, derived series and
  chart kind). After saving, the view becomes a normal editable saved view.
- **Labels**: new `com_ui_data_lab_*` keys added to `en` and promoted to all 58
  locale bundles with English fallback values (same policy as existing
  Data Lab keys).
- **Tests**: `PythonPanel.spec.tsx` (run success/output, NOT_CONFIGURED,
  error/empty states), `DataLabView.spec.tsx` (shared-view import flow),
  `DataLabRoute.spec.tsx` (shared name reaches the import dialog).

### Limits / gaps

- Python execution was not exercised against a live Code API sandbox; the UI
  and handler paths are covered with mocked responses and the existing
  `NOT_CONFIGURED` route test.
- Importing a shared view copies the snapshot once; it is not a live link to
  the original view, and subsequent edits do not propagate back.
- The Python panel is shown when a table is loaded; it is not offered on the
  empty state.

## C12 — Canvas / Artifacts

### Delivered

- **Canvas restore/compare/export wiring**: `CanvasWorkspace` accepts optional
  backend hooks (`onRestoreVersion`, `compareVersion`, `onExportDocument`) while
  keeping local behavior when they are absent. `CanvasRoute` supplies them for
  `/canvas?artifactId=...`:
  - restore calls `POST /api/artifacts/:id/versions/:version/restore`;
  - compare calls `GET /api/artifacts/:id/compare?from=&to=` and
    `VersionHistory` renders backend changes, loading and error/fallback states;
  - export calls `GET /api/artifacts/:id/export?format=md` (falling back to the
    local Markdown download if the endpoint is absent or fails).
  Newly saved Canvas versions are linked to their backend revision number via
  `CanvasVersion.remoteVersion`, and version creation/restore send
  `expectedVersion` when the current remote revision is known.
- **Single-revision delete endpoint**: added
  `deleteArtifactVersion(artifactId, version)` in
  `packages/data-schemas/src/methods/artifactVersion.ts` (recalculates the
  artifact's `currentVersion` after deleting the latest revision) and
  `DELETE /api/artifacts/:id/versions/:version` in
  `packages/api/src/artifacts/handlers.ts` with the existing ownership check
  (404 for other users). `api/server/routes/artifacts.js` wires the method.
- **Revision concurrency lock**: `packages/api/src/artifacts/handlers.ts`
  serializes revision writes per artifact with an in-process promise queue,
  re-checks `expectedVersion` against the freshly loaded artifact (409
  `VERSION_CONFLICT` with `currentVersion` when stale), and maps duplicate-key
  (`11000`) revision races to 409. Applies to append and restore; delete uses
  the same per-artifact lock.
- **Artifact library UI**: new `ArtifactLibrary` panel
  (`client/src/components/Artifacts/ArtifactLibrary.tsx`) lists the user's
  artifacts, shows revisions for the selected artifact, links to
  `/canvas?artifactId=...`, and deletes single revisions through the new
  endpoint with loading/error/retry states. Mounted at `/artifacts`
  (`ArtifactsRoute.tsx`, route table and sidebar link).
- **Data provider**: `dataService.createArtifactVersion` accepts
  `expectedVersion`; added `deleteArtifactVersion` and `exportArtifact`.
- **Tests**:
  - `packages/data-schemas/src/methods/artifactVersion.spec.ts` (single-revision
    delete and `currentVersion` recalculation);
  - `packages/api/src/artifacts/handlers.spec.ts` (delete endpoint/ownership,
    stale `expectedVersion` 409, concurrent revision serialization, duplicate
    key 409);
  - `api/server/routes/__tests__/artifacts.spec.js` (route wiring for delete);
  - client `Canvas` tests (`state.spec.ts`, `VersionHistory.spec.tsx`,
    `CanvasWorkspace.spec.tsx`, `CanvasRoute.spec.tsx`) and
    `ArtifactLibrary.spec.tsx`.
- **Labels**: new `com_ui_canvas_*` and `com_ui_artifact_library_*` keys added to
  `en` and promoted to all 58 locale bundles with English fallback values.

### Limits / gaps

- The per-artifact lock is process-local; across multiple API instances the
  optimistic `expectedVersion` check and the unique
  `(artifactId, version)` index are the cross-instance guards. Clients that do
  not send `expectedVersion` can still hit a duplicate-key 409 under a
  cross-instance race and retry.
- Canvas remote history is limited to local snapshots that carry a
  `remoteVersion`; the route does not preload every historical backend revision
  into the local version list.
- Canvas local version delete still removes only the local snapshot; it is not
  wired to `DELETE /api/artifacts/:id/versions/:version`.
- Artifact export downloads the backend text with the local Markdown filename;
  the server's `Content-Disposition` filename is not read by the client.
- No new dependencies were added.
