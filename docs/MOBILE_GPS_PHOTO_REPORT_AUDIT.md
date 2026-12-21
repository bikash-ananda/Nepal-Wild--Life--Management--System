# Mobile GPS, Photo Capture, and Report Audit

## Findings

- The field camera already opens full-screen and supports zoom. Camera capture and phone-photo fallback already feed the field report queue.
- Field photo capture requested a new GPS fix and refused the photo when GPS was unavailable or slow. This could hold up capture for 15 seconds.
- Public capture requested GPS only after the photo was taken, then waited for that request. Public reports also rejected photos without coordinates.
- Public report completion called `setAudioNote`, but no such state existed. The completion handler could fail after a report had been saved. Its success message also claimed to save a voice note even though public capture has no voice-note recorder.
- Image inference was already connected through durable server-side AI jobs. Field capture polls for the AI result, and public capture polls through its private report token. AI predictions are presented as preliminary until expert verification.

## Changes

- Added a shared foreground GPS manager. It shares one browser location watch, pauses it while the page is hidden, marks fixes fresh or stale, and exposes manual refresh.
- Public capture starts location tracking only after the person accepts the revised consent. Consent text now says GPS is optional. The consent version moved to v3 so people who accepted the earlier text see the updated terms; already-consented v2 reports waiting in offline storage remain eligible to sync.
- Field and public photo capture no longer wait for GPS. Captures keep the latest available fix or save with `location_status: pending` and no coordinates.
- Stored photo time separately from GPS fix time. Observations and verification samples include location status, source, accuracy, and device timezone. Backend validation rejects partial or out-of-range coordinate pairs.
- Removed the undefined audio setter and the misleading audio success claim. Audio remains optional and is not recorded by this public workflow.
- Public completion now distinguishes a server receipt from a report that is saved locally and waiting for internet.

## Verification

- Frontend tests: 28 passed.
- Backend tests: 183 passed.
- Frontend lint and production build passed.
- Repository-wide TypeScript check still reports pre-existing project/dependency typing errors; this JavaScript change does not add a location-manager type error.

## Limits

- No physical Android/iPhone, GPS receiver, camera permission prompt, or field network was available for this change. Real-device capture, permission denial, backgrounding, offline retry, and AI result timing still need device acceptance checks.
- SpeciesNet may return a preliminary species name, a broad animal class, or require expert review. This UI does not convert an uncertain model output into a confirmed species.
