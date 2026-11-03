# Evolve Podcast — Publishing Automation Spec

## Summary
One episode record, filled in once and approved by Blend, pushes title, description, thumbnail and publish date to YouTube and the website, and prepares everything for Spotify.

| Destination | Fields | Automatable? | How |
| --- | --- | --- | --- |
| YouTube | Title, description, thumbnail, publish date | Yes | YouTube Data API v3: upload private with scheduled `publishAt`, then set thumbnail |
| Spotify | Title, description, thumbnail, publish date | Partly | No public upload API for Spotify for Creators. Tool prepares a copy-ready packet; 8limbs uploads and pastes the scheduled link back |
| Website | Speaker bio + headshot, guest bio(s) + headshot(s), landscape + portrait thumbnail | Yes, if the CMS has an API | CMS adapter (CMS to be confirmed) |
| Apple Podcasts | — | Already automatic | Syncs from Spotify RSS feed |

Out of scope: editing, thumbnail design in Canva, LinkedIn posting.

## Workflow
1. **Fill the episode record** (8limbs): title, description, publish date, people, files. Bios and headshots come from Blend (Mel).
2. **Validate** (automatic): required fields, image sizes and formats, publish slot (usual: Friday 8–10am Eastern; warn, don't block).
3. **Send for approval**: Emma or Mel, plus Caroline, approve. Name and timestamp recorded.
4. **Schedule YouTube** (automatic): upload private, set `publishAt` and thumbnail, save scheduled link.
5. **Prepare Spotify** (manual, guided): copy-ready packet; paste scheduled link back.
6. **Stage the website** (automatic): draft page with bios, headshots, thumbnails, scheduled links.
7. **Go live** (Friday): YouTube and Spotify release on schedule; Apple follows from RSS within hours (up to 24).
8. **Swap links**: replace scheduled links with live links; publish the website page.

## Data model
```json
{
  "episode_number": 15,
  "slug": "operationalizing-marketing-orgs",
  "title": "Operationalizing Marketing Orgs",
  "description": "Shared show notes used by every platform unless overridden",
  "publish_at_local": "2026-11-13T08:00:00",
  "timezone": "America/New_York",
  "status": "draft | in_review | approved | scheduled | live",
  "people": [
    { "role": "host",  "name": "", "title": "", "company": "", "bio": "", "headshot": "storage path" },
    { "role": "guest", "name": "", "title": "", "company": "", "bio": "", "headshot": "storage path" }
  ],
  "youtube": {
    "title_override": null, "description_override": null,
    "video_file": "storage path or Drive link", "thumbnail": "storage path",
    "video_id": null, "scheduled_url": null, "live_url": null
  },
  "spotify": {
    "title_override": null, "description_override": null,
    "audio_file": "storage path or Drive link", "use_youtube_thumbnail": true, "thumbnail": null,
    "scheduled_url": null, "live_url": null
  },
  "website": {
    "thumbnail_landscape": "storage path", "thumbnail_portrait": "storage path",
    "article_doc": "link", "cms_item_id": null, "page_url": null
  },
  "approvals": [ { "name": "", "email": "", "approved_at": "" } ],
  "audit": [ { "at": "", "by": "", "action": "", "result": "", "detail": {} } ]
}
```

## YouTube details
| Field | API | Constraint |
| --- | --- | --- |
| Video | `videos.insert` (resumable) | Final MP4 |
| Title | `snippet.title` | ≤ 100 chars; no `<` `>` |
| Description | `snippet.description` | ≤ 5,000 bytes; no `<` `>` |
| Publish date | `status.privacyStatus=private` + `status.publishAt` (UTC) | Must be private for `publishAt` to apply |
| Thumbnail | `thumbnails.set` | Verified channel; JPG/PNG ≤ 2 MB; 1280×720 recommended |

OAuth 2.0, scope `https://www.googleapis.com/auth/youtube.upload` (plus `youtube` if thumbnails need it), signed in once by the channel owner; refresh token in Secret Manager.

## Spotify options considered
| Option | Decision |
| --- | --- |
| Guided manual upload | **Chosen** |
| Browser automation | Rejected: fragile, may breach terms, 2FA |
| Move to a host with an API, keep Spotify via RSS | Deferred: changes the RSS feed Apple reads from |

## Risks
| Risk | Mitigation |
| --- | --- |
| Unverified YouTube API project locks uploads to private | Apply for API compliance audit before launch; test with unlisted video |
| API quota | Check per-upload cost vs. daily quota; weekly cadence should fit |
| Time zones / DST | Store NY local time + zone; tested conversion |
| Wrong data on a live page | Website stays draft until approval; separate publish step |
| Token expiry | Alert on failure; manual SOP steps remain the fallback |

## Answered
- **CMS:** Webflow; 8limbs has API credentials.
- **Speaker:** not always the host; sometimes another Blend person (SME).
- **YouTube / Google Cloud:** Blend gave 8limbs access; 8limbs signs in with Blend's account for the one-time OAuth connect.

## Open questions
- Allowlist emails (Emma, Mel, Caroline, 8limbs staff): to be provided.
- Does the Webflow template support multiple guests? (Check the collection schema.)
- Website thumbnail pixel sizes?
- Is the YouTube channel verified (needed for custom thumbnails)?
- Where do final MP4s live today and how large are they?
