# Eval regression gate (CI)

`scripts/eval-gate.mjs` compares the newest eval run for a dataset against the
previous run (or an explicit `--baseline` / `--candidate` pair) and exits
non-zero when the candidate regresses past the configured thresholds.

## Local run

```bash
# Runs exported as JSON (array or { "runs": [...] })
node scripts/eval-gate.mjs --runs evals.json --dataset "Default"

# Or straight from a running API with a user JWT
node scripts/eval-gate.mjs --api https://chat.example.com --token "$EVAL_TOKEN" --dataset "Default"

# Stdin
node scripts/eval-gate.mjs --runs - < evals.json
```

Threshold flags (or env vars):

| Flag | Env | Default | Meaning |
|---|---|---|---|
| `--min-pass-rate` | `EVAL_GATE_MIN_PASS_RATE` | `0` | Minimum candidate pass rate (0..1) |
| `--max-regressions` | `EVAL_GATE_MAX_REGRESSIONS` | `0` | Maximum allowed passed -> failed cases |
| `--max-pass-rate-drop` | `EVAL_GATE_MAX_PASS_RATE_DROP` | `0` | Maximum allowed pass-rate drop vs baseline |

Add `--json` for a machine-readable report.

## GitHub Actions hook

Create an eval run against the deployed API (or load a committed baseline
file), then gate the merge:

```yaml
- name: Eval regression gate
  env:
    EVAL_TOKEN: ${{ secrets.EVAL_TOKEN }}
    EVAL_GATE_MIN_PASS_RATE: '0.9'
    EVAL_GATE_MAX_REGRESSIONS: '0'
    EVAL_GATE_MAX_PASS_RATE_DROP: '0'
  run: |
    node scripts/eval-gate.mjs \
      --api "${{ vars.BAANZON_URL }}" \
      --token "$EVAL_TOKEN" \
      --dataset "Default"
```

The script exits `1` on any regression beyond the thresholds, so no extra
failure handling is required. It is dependency-free Node ESM.

## Tests

```bash
node --test scripts/eval-gate.test.mjs
```
