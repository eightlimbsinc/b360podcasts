# Evolve Publisher

Internal tool for 8limbs to publish episodes of **Evolve**, Blend360's podcast, from one episode record to YouTube, the website CMS, and (manually) Spotify.

## Who uses it
- **8limbs** (vendor, owner of this repo): fills in episodes, runs publishing.
- **Blend360 marketing** (client): approves each episode before anything publishes. Approvers: Emma or Mel, plus Caroline.

## Source of truth
- `docs/spec.md` — full spec: workflow, data model, destinations, asset rules, risks.
- `reference/evolve-episode-form.html` — working single-file prototype of the form. Reuse its fields, validation rules and copy. Rebuild it properly; don't ship the prototype as-is.

## Stack (decided)
- **Next.js (App Router, TypeScript)** on **Vercel** for the UI.
- **Firebase**: Firestore for episode records and the audit log; Firebase Storage for images and media; Firebase Auth (Google sign-in) restricted to an allowlist of emails.
- **Publishing jobs run in Firebase Cloud Functions (2nd gen)**, not in Vercel routes. Video uploads are large and slow; Vercel function body and time limits will break them.
- `googleapis` for the YouTube Data API v3.

## Hard rules
- **Nothing publishes without approval.** Publish actions stay disabled until the episode status is `approved`, with approver name and timestamp recorded.
- **Secrets never in the repo or the browser.** YouTube OAuth refresh token and CMS API key live in Firebase/Google Secret Manager; only Cloud Functions read them. Add `.env*` to `.gitignore`. Never print credentials in logs.
- **Time zones:** store publish time as local `America/New_York` time plus zone; convert to UTC per platform. Never hard-code a fixed EST offset.
- **YouTube:** upload with `privacyStatus: "private"` and `publishAt` (UTC); then `thumbnails.set`. No end screens or cards. Title ≤ 100 chars, description ≤ 5,000 bytes, no `<` or `>` in either.
- **Spotify for Creators has no public upload API.** Do not attempt browser automation. Build a “Spotify packet” screen (copy buttons, file downloads, date) and a field to paste back the scheduled link.
- **Apple Podcasts:** no integration; it syncs from Spotify's RSS feed.
- **Multiple guests:** people are a list with a `role` (`host` | `guest`); never assume exactly one guest.
- **Speaker isn't always the host:** the `host` role means the Blend-side speaker, who is sometimes a Blend SME rather than the regular host. Label it "Speaker" in the UI and on the website.
- **Website pages publish as drafts first.** Going live and swapping scheduled links for live links are separate, explicit steps.
- Every publish action writes to an audit log: who, what, when, result, platform IDs/URLs.

## Website CMS — Webflow (confirmed)
The Evolve episode pages are on **Webflow**, and 8limbs has API credentials. The Webflow API token goes in Secret Manager like the other secrets, never in the repo, chat or browser. Still build behind an adapter interface so the CMS is swappable:

```ts
interface WebsiteAdapter {
  createDraft(ep: Episode): Promise<{ itemId: string; previewUrl?: string }>;
  updateLinks(itemId: string, links: { youtube?: string; spotify?: string }): Promise<void>;
  publish(itemId: string): Promise<{ liveUrl: string }>;
}
```
Use the Webflow Data API v2 (CMS collection items, draft then publish). Ask before guessing collection or field names, and check whether the template supports more than one guest.

## Brand (for UI)
- Colors: navy `#031F38`, neon turquoise `#22E8EB`, off-white `#F2F1EC`, dark gray, washed blue.
- Fonts: Monument Extended (display) and PP Telegraf (body), Regular weight only; size drives hierarchy. These are paid fonts; until the font files are added to `/public/fonts`, fall back to Unbounded and Manrope from Google Fonts.
- Support light and dark mode.

## Build order
Work in this order and stop for user review at the end of each phase.
1. **Scaffold + episode form**: Next.js app, Firebase Auth allowlist, Firestore episode model, the form (port from the prototype), image upload to Storage with dimension checks, readiness panel.
2. **Approval**: status flow `draft → in_review → approved → scheduled → live`; approver sign-off screen; publish buttons locked until approved.
3. **YouTube**: one-time OAuth connect flow for the channel owner (store refresh token in Secret Manager); Cloud Function that streams the MP4 from Storage to YouTube with a resumable upload, sets `publishAt` and the thumbnail, saves the video URL. Include a dry-run mode that uploads as unlisted to a test channel.
4. **Website CMS**: adapter + implementation for the confirmed CMS; draft creation, link swap, publish.
5. **Spotify packet**: copy-ready screen and link paste-back.

## Things to flag to the user, not decide alone
- The Google Cloud project must pass YouTube's API compliance audit, or videos uploaded through the API stay private. Flag this at the start of phase 3.
- Confirm the YouTube channel is verified (needed for custom thumbnails).
- Confirm website thumbnail pixel sizes (landscape and portrait) before adding strict validation.
- Check current YouTube API quota cost per upload against the project's daily quota.

## Asset rules
| Asset | Size | Format |
| --- | --- | --- |
| Speaker/guest headshot | 626 × 770 px (strict) | JPG/PNG, no embedded text, face + upper body in safe zone (10–12% top/sides, 12–15% bottom) |
| YouTube thumbnail | 1280 × 720 px (warn if different) | JPG/PNG, ≤ 2 MB |
| Spotify thumbnail | defaults to YouTube thumbnail | JPG/PNG |
| Website landscape / portrait thumbnail | TBC | JPG/PNG |
| Final video / audio | — | MP4 / MP3 |

## Working style
- The user (Raffy) prefers concise updates and working versions first, then iteration.
- Write tests for validation logic and the New York → UTC conversion (cover DST changes in March and November).
- Keep a short `README.md` with setup steps: Firebase project, Secret Manager entries, Vercel env vars, YouTube OAuth client setup.
