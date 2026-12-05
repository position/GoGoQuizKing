# Local-first Architecture

GoGoQuizKing reads and writes quiz play data locally first while keeping points, badges, missions,
and rankings authoritative in Supabase.

## Data flow

```text
Quiz list/detail request
  -> IndexedDB cache (immediate when available)
  -> Supabase refresh (background)
  -> IndexedDB cache update

Answer/navigation
  -> Pinia state
  -> IndexedDB play-progress snapshot

Quiz completion
  -> IndexedDB attempt-outbox
  -> sync_quiz_attempt RPC when online
  -> attempt + points + badges + missions in one database transaction
  -> remove outbox item only after success
```

The service worker continues to own application asset and HTTP response caching. IndexedDB access is
performed directly by the page. The client plugin only listens for connectivity/visibility changes
and flushes the IndexedDB outbox.

## IndexedDB stores

- `quiz-lists`: cached public/filter-specific quiz lists
- `quiz-bundles`: a quiz and its ordered questions
- `play-progress`: resumable answers and current question
- `attempt-outbox`: authenticated completions waiting for server confirmation

The database is named `gogoquizking-local`. Schema changes must increment `DATABASE_VERSION` in
`composables/use-local-first.ts`.

## Consistency rules

- Cached quiz data is stale-while-revalidate. A cached quiz can start immediately; the next play uses
  the refreshed bundle.
- Saved progress is restored only when the quiz `updated_at` value still matches.
- A client-generated attempt UUID is the idempotency key.
- The outbox item is deleted only after `sync_quiz_attempt` succeeds.
- Supabase calculates and commits rewards. IndexedDB values never grant points or ranking credit.
- The server re-grades `p_answers` against `quiz_questions` (migration 026). Client `score` and
  `consecutive_correct` are ignored. Points/badges/missions are granted once per user per quiz per day (KST),
  and zero-score attempts are recorded without rewards.
- Outbox items are dropped when the server rejects them permanently (`P0001`, `42501`, `22xxx`, `23xxx`),
  after 10 failed attempts, or after 30 days. Items of other accounts are kept until that account signs in.
- If IndexedDB is unavailable, `queueQuizAttempt` returns `false` and the completion is still synced
  immediately when online.

## Deployment

Apply `supabase/migrations/024_add_local_first_quiz_attempt_sync.sql` before deploying the frontend.
The frontend deliberately keeps a completion in the outbox when the RPC is unavailable, but rewards
will remain pending until the migration exists.

## Manual verification

1. Open a quiz online once so its bundle is cached.
2. In browser developer tools, switch the network to Offline.
3. Reload the play URL, answer several questions, leave, and reopen it. Confirm progress is restored.
4. Complete the quiz offline and confirm the pending-sync banner appears.
5. Restore the network. Confirm the banner disappears, the sync notification appears, and exactly one
   attempt and one set of rewards are recorded in Supabase.
