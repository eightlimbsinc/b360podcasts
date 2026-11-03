# Evolve Publisher

Internal tool for 8limbs to publish episodes of **Evolve** (Blend360's podcast) from one episode record. See `CLAUDE.md` for rules and `docs/spec.md` for the full spec.

**Status:** phase 2. You can create and edit episodes, upload images with dimension checks, see a readiness panel, and run the approval flow (draft → in review → approved) with Blend sign-off. Publishing comes in phases 3–5.

Stack: Next.js (App Router, TypeScript) on Vercel · Firebase Auth (Google) · Firestore · Firebase Storage · Cloud Functions (2nd gen).

## How approval works

1. 8limbs fills in the episode. When every readiness check passes, **Send for review** locks the content.
2. Blend signs off on the episode's sign-off page (`/episodes/{id}/review`). It needs **one of Emma or Mel** (group `content`) **and Caroline** (group `final`), in either order.
3. With both sign-offs the status becomes **approved**. Each approval records name, email, time and a hash of the exact content approved.
4. An approver can **Request changes** with a note, which sends the episode back to draft and clears approvals. 8limbs can also move it **Back to draft to edit**; that clears approvals too.

Status changes run only in the `episodeWorkflow` Cloud Function. Firestore rules stop the browser from writing status or approvals, and stop content edits outside draft. Every change, including refused attempts, goes to the episode's audit log.

## Run it locally (no Firebase project needed)

Requires Node 22 and Java 21+ (for the emulators).

```bash
npm install
```

```bash
npm --prefix functions install
```

```bash
npm run emulators
```

In a second terminal, allow yourself, then start the app:

```bash
npm run seed:emulator -- you@8limbsinc.net emma@blend360.com:content:Emma caroline@blend360.com:final:Caroline
```

Each entry is `email[:group[:Name]]`; group `content` is Emma/Mel, `final` is Caroline, and no group means not an approver.

```bash
echo "NEXT_PUBLIC_USE_EMULATORS=true" > .env.local && npm run dev
```

Open http://localhost:3000. In emulator mode the sign-in card shows an email box, so you don't need a Google popup. Emulator data is wiped when the emulators stop.

## Tests

```bash
npm test
```

Covers validation and the New York → UTC conversion, including both DST changes.

```bash
npm run test:rules
```

Runs the Firestore and Storage security rules tests against the emulators.

## Firebase setup (one time, by hand)

1. **Create a project** at https://console.firebase.google.com. Use the Blaze plan: the approval Cloud Function needs it.
2. **Authentication** → Sign-in method → enable **Google**. Under Settings → Authorized domains, add your Vercel domain(s), e.g. `evolve-publisher.vercel.app`.
3. **Firestore** → create database (production mode). A US region such as `us-east1` is a sensible default.
4. **Storage** → get started, in the same region.
5. **Allowlist:** in Firestore, create a collection `allowlist` with one document per person. The **document ID** is their email in lowercase (e.g. `raffy@8limbsinc.net`). Fields:
   - `name` (string): shown on approvals, e.g. `Emma`.
   - `approval_group` (string, approvers only): `content` for Emma and Mel, `final` for Caroline. Leave it out for 8limbs staff.

   To remove access, delete the document.
6. **Deploy the rules:**

   ```bash
   npx firebase login
   ```

   ```bash
   npx firebase use --add
   ```

   ```bash
   npx firebase deploy --only firestore:rules,storage,functions
   ```

   The Storage rules read the Firestore allowlist. On the first deploy the CLI asks to grant Storage permission to read Firestore; say yes. Functions deploy to `us-east1` (set in `src/lib/config.ts`) and need the Blaze plan.
7. **Web app config:** Project settings → Your apps → add a Web app. Copy its config values into `.env.local` (start from `.env.example`). These values are public identifiers, not secrets.

## Vercel

1. Import the repo into Vercel (framework: Next.js).
2. Under Settings → Environment Variables, add the six `NEXT_PUBLIC_FIREBASE_*` values from `.env.example` for Production and Preview. Don't set `NEXT_PUBLIC_USE_EMULATORS`.
3. Add the Vercel domain to Firebase Auth's authorized domains (step 2 above).

## Coming in later phases

- **Secret Manager** (phase 3–4): `YOUTUBE_REFRESH_TOKEN`, `YOUTUBE_OAUTH_CLIENT_ID`, `YOUTUBE_OAUTH_CLIENT_SECRET` and the CMS API key. Only Cloud Functions read these; they never go in Vercel or the browser.
- **YouTube OAuth client** (phase 3): a Google Cloud OAuth client (Web application) in the same project, with the YouTube Data API v3 enabled. The project must pass YouTube's API compliance audit, or API uploads stay private.

## Layout

| Path | What |
| --- | --- |
| `src/lib/types.ts` | Episode model and per-platform derived values |
| `src/lib/time.ts` | New York ↔ UTC conversion and publish-slot check |
| `src/lib/validation.ts` | Image specs and readiness checks (pure, unit-tested) |
| `src/lib/approval.ts` | Approval rules and status transitions (pure, unit-tested; used by the function and the UI) |
| `functions/src/index.ts` | `episodeWorkflow` Cloud Function that applies status changes |
| `src/lib/episodes.ts` | Firestore reads/writes, audit log, image uploads |
| `src/lib/auth.tsx` | Google sign-in and allowlist check |
| `src/components/` | Form, image field, readiness and approval panels |
| `src/app/episodes/[id]/review/` | Approver sign-off page |
| `firestore.rules`, `storage.rules` | Access control (the allowlist is enforced here) |
| `reference/` | Original single-file prototype |
