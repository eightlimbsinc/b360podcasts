# Evolve Publisher

Internal tool for 8limbs to publish episodes of **Evolve** (Blend360's podcast) from one episode record. See `CLAUDE.md` for rules and `docs/spec.md` for the full spec.

**Status:** phase 1. You can create and edit episodes, upload images with dimension checks, and see a readiness panel. Approval and publishing come in phases 2–5.

Stack: Next.js (App Router, TypeScript) on Vercel · Firebase Auth (Google) · Firestore · Firebase Storage.

## Run it locally (no Firebase project needed)

Requires Node 20+ and Java 21+ (for the emulators).

```bash
npm install
```

```bash
npm run emulators
```

In a second terminal, allow yourself, then start the app:

```bash
npm run seed:emulator -- you@8limbsinc.net
```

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

1. **Create a project** at https://console.firebase.google.com. Use the Blaze plan: Cloud Functions in phase 3 need it.
2. **Authentication** → Sign-in method → enable **Google**. Under Settings → Authorized domains, add your Vercel domain(s), e.g. `evolve-publisher.vercel.app`.
3. **Firestore** → create database (production mode). A US region such as `us-east1` is a sensible default.
4. **Storage** → get started, in the same region.
5. **Allowlist:** in Firestore, create a collection `allowlist` with one document per person. The **document ID** is their email in lowercase (e.g. `raffy@8limbsinc.net`), and fields are optional (e.g. `name`). Add 8limbs staff and the Blend approvers. To remove access, delete the document.
6. **Deploy the rules:**

   ```bash
   npx firebase login
   ```

   ```bash
   npx firebase use --add
   ```

   ```bash
   npx firebase deploy --only firestore:rules,storage
   ```

   The Storage rules read the Firestore allowlist. On the first deploy the CLI asks to grant Storage permission to read Firestore; say yes.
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
| `src/lib/episodes.ts` | Firestore reads/writes, audit log, image uploads |
| `src/lib/auth.tsx` | Google sign-in and allowlist check |
| `src/components/` | Form, image field, readiness panel |
| `firestore.rules`, `storage.rules` | Access control (the allowlist is enforced here) |
| `reference/` | Original single-file prototype |
