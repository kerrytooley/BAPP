# Release A migrations

Admin SDK scripts that move existing (1.0) data to the membership model. Each
is idempotent, **changes nothing unless `--apply` is given**, and reports counts
(never codes, which are credentials).

```sh
pnpm --filter @bapp/admin migrate <migration> --project <project-id> [--bucket <bucket>] [--apply]
```

Credentials: Application Default Credentials (`gcloud auth application-default login`)
for a live project; with `FIRESTORE_EMULATOR_HOST` / `FIREBASE_STORAGE_EMULATOR_HOST`
set, the emulators. Always do a dry run first and read the report.

## Order

| When | Migration | What it does |
|---|---|---|
| Before 1.1 ships | *(deploy `firebase/firestore.rules`, the adoption rules)* | 1.1's create batch is rejected by the live v1 rules |
| Adoption window | `expires-at` | Deletion date on every survey (119 days from creation; surveys already older get 30 days' grace) and on its children |
| Adoption window | `membership` | Empty membership fields, admin-only `private/codes`, `joinCodes` lookups. Needs `expires-at`. Reports codes shared by two surveys (`conflicts`) |
| Switch-over (1.0 retired) | `media-paths --bucket …` | Moves location media from `locations/…` to `surveys/{id}/locations/…` and repoints references |
| Switch-over | `reconcile` | Removes members with no proof of a current code (planted while membership was writable by anyone); takes admin from members whose proof is only the surveyor code; deletes stray `joinCodes`. Members whose proof is for replaced codes are kept and counted (`staleProofs`) |
| Switch-over | `strip-legacy-codes` | Removes the codes from survey documents (members can read those) |
| Switch-over | `legacy-flag --value false` | Turns off 1.1's legacy code writes and lookups (`config/flags`) |
| Switch-over | *(deploy `firestore.membership.rules` and `storage.membership.rules`)* | |

Tests: `pnpm --filter @bapp/admin test` (each migration against the emulators) and
the rehearsal in `packages/repository/test/emulator/rehearsal.test.ts`, which runs
the whole sequence with the app's repositories on either side of the switch-over.
