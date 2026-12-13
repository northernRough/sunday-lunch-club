# Sunday Lunch Club - Project Brief

## What is it?
A shared web app for 6 friends (Nick, Denise, Liz, Martin, Kerrie, Kevin) to rate pubs they visit for Sunday lunch. Each person scores the pub across 7 categories (1-5 stars), and the app ranks pubs on a leaderboard.

## Tech stack
- **Frontend:** Single `index.html` file (vanilla HTML/CSS/JS, no framework)
- **Backend:** Firebase Realtime Database (project: `sunday-lunch-club`)
- **Hosting:** Netlify at `https://sunday-lunch-club.netlify.app`
- **Deployment:** GitHub repo connected to Netlify (push to main = auto deploy)
- **Functions:** two Netlify functions in `netlify/functions/` (see Files)
- **Environment variable:** `ANTHROPIC_API_KEY`, set in Netlify, used by `summarise.mjs`

## Firebase config
- Project ID: `sunday-lunch-club`
- Database URL: `https://sunday-lunch-club-default-rtdb.europe-west1.firebasedatabase.app`
- Firebase compat SDK loaded via CDN (v10.8.0)
- Security rules: open read/write on the app's own paths only (`pubs`, `scores`, `attendance`, `summaries`, `anticipation`, `summaryStyle`, `appVersion`)
- No authentication

## Database structure
```
pubs/
  {pubId}/
    name: string
    area: string
    lat, lon: string (optional; set when the address is picked from the lookup)
    date: string (YYYY-MM-DD, or "" for a candidate)
    time: string (HH:MM, optional booking time)
    chosenBy: string (member name)

scores/
  {pubId}:{memberName}/
    roast_quality: number (1-5)
    hero_quantity: number (1-5)
    allergy_options: number (1-5)
    drinks: number (1-5)
    atmosphere: number (1-5)
    service: number (1-5)
    chat_quality: number (1-5)
    _comment: string (optional)

attendance/{pubId}/{memberName}: true     "Who's in?" RSVPs
summaries/{pubId}: string                 AI summary of a visited pub
anticipation/{pubId}: string              AI hype line for a booked pub
summaryStyle: string                      tone override for the AI text
appVersion: any                           changing it reloads every open client
```

## Scoring categories (in priority order)
1. Roast/Meal Quality (🍖) - Meat, veg, trimmings, gravy, Yorkshires
2. Meat/Hero Quantity (🥩) - Generous portions
3. Allergy Options & Quality (🌿) - Dietary alternatives
4. Drinks & Beer Selection (🍺) - Range, quality
5. Atmosphere & Setting (✨) - Ambience, décor
6. Service (🤝) - Friendly, attentive, efficient
7. Chat Quality (🗣️) - Banter, conversation, good company

## Members
Nick, Denise, Liz, Martin, Kerrie, Kevin

## URL scheme
- Base: `https://sunday-lunch-club.netlify.app`
- Per-person: `?user=nick`, `?user=denise`, etc.
- Admin: `?user=nick&admin=true`
- User selection saved to localStorage (`slc-user` key)

## Key features
- **Leaderboard:** Pubs ranked by average score across all raters. Medals for top 3.
- **Candidates:** A pub with no date is a candidate. Candidates sit in their own "Candidates" section, cannot be voted on, have no RSVPs and get no hype line. Adding a date turns a candidate into a booking and moves it to "Coming Up". The add form leaves the date blank by default. (`isCandidate` in `index.html`.)
- **Address lookup:** In the add and edit forms, entering a pub name lists matching addresses (also on the "Find address" button). Picking one fills the area field and stores `lat`/`lon`, which the Directions link then uses. The area field stays editable, so an address can always be typed by hand. Search is biased to a box from Winchester to Guildford to Midhurst, with a wider UK search as a fallback.
- **AI text:** Visit summaries and pre-visit hype lines come from `/api/summarise`. It tries `claude-fable-5-2` and falls back to `claude-opus-5-5`.
- **Upcoming pubs:** Dated future bookings shown in a separate "Coming Up" section (with "Who's in?" RSVPs). Voting opens **30 minutes after the booking start time** (booking time defaults to 1pm if unset). A "Vote now" prompt then appears both on the leaderboard pub card and on the "Coming Up" card. The booking stays in "Coming Up" until **2 hours after the start** so people can vote while still eating. Editable and deletable.
- **Per-person scoring:** 1-5 stars per category. Unscored categories excluded from averages (not zero). Tap star again to deselect.
- **Everyone's scores:** Pub detail page shows each member's individual scores with 2-column category layout.
- **Export/Import:** CSV export (copy to clipboard) and import (paste CSV, merges by pub name + date).
- **Admin mode:** URL param `admin=true` enables edit/delete on all pubs and remove individual member scores.
- **Real-time sync:** Firebase listeners update the UI live when anyone changes data.

## Design system
- Dark pub theme: background `#1a1410`, cards `#2a2118`, accent gold `#d4a24e`
- Fonts: Playfair Display (headings), DM Sans (body)
- Mobile-first, works as iPhone home screen web app
- Icon: `slc-icon.png` (512x512), referenced via apple-touch-icon meta tag

## Files
- `index.html` - The entire app (single file)
- `netlify/functions/summarise.mjs` - `/api/summarise`: AI summaries and hype lines (Anthropic API)
- `netlify/functions/places.mjs` - `/api/places`: address lookup, a proxy to OpenStreetMap Nominatim (no key needed)
- `netlify.toml` - functions directory, cache headers, secret-scan setting
- `slc-icon.png` - App icon (512x512)
- `SLC_BRIEF.md` - This file

## Nick's preferences
- British spelling
- Iterative development - working v1 first, layer features
- Vanilla HTML/CSS/JS preferred for simple apps
- Firebase Realtime Database for shared data
- Netlify for hosting
