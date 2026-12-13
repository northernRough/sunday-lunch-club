# Sunday Lunch Club - Project Brief

## What is it?
A shared web app for 6 friends (Nick, Denise, Liz, Martin, Kerrie, Kevin) to rate pubs they visit for Sunday lunch. Each person scores the pub across 7 categories (1-5 stars), and the app ranks pubs on a leaderboard.

## Tech stack
- **Frontend:** Single `index.html` file (vanilla HTML/CSS/JS, no framework)
- **Backend:** Firebase Realtime Database (project: `sunday-lunch-club`)
- **Hosting:** Netlify at `https://sunday-lunch-club.netlify.app`
- **Deployment:** GitHub repo connected to Netlify (push to main = auto deploy)
- **Functions:** one Netlify function in `netlify/functions/` (see Files)
- **Environment variable:** `ANTHROPIC_API_KEY`, set in Netlify, used by `summarise.mjs`

## Firebase config
- Project ID: `sunday-lunch-club`
- Database URL: `https://sunday-lunch-club-default-rtdb.europe-west1.firebasedatabase.app`
- Firebase compat SDK loaded via CDN (v10.8.0)
- Security rules: open read/write on the app's own paths only (`pubs`, `scores`, `attendance`, `summaries`, `anticipation`, `summaryStyle`, `appVersion`, `photos`, `says`, `logs`)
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
    fancy/{memberName}: true (candidate votes)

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
summaries/{pubId}: string                 AI verdict on a visited pub
summaries/_year_{year}: string            AI round-up of a year
photos/{pubId}/{memberName}: string       plate photo as a JPEG data URL (needs its own rule)
says/{awardKey}/{memberName}: string      award holder's own line (needs its own rule)
logs/{pushId}: {who, when, kind, build, text}   diagnostics, admin view only (needs its own rule)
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

**A pub's life:** candidate (no date) → booking in "Coming Up" (dated) → voting open (30 minutes after the booking start; defaults to 1pm) → sealed → revealed and ranked.

- **Candidates:** A pub with no date. Members tap 👍 to say they fancy it (`pubs/{id}/fancy/{member}`); the list sorts by votes. "Suggest it" shares the pub to the group chat. Adding a date moves it to "Coming Up". The add form leaves the date blank by default. (`isCandidate`)
- **Whose turn:** The Candidates heading names who is next to choose: the member who chose least recently, never-chosen first in club order. (`nextChooser`) This assumes individuals take turns, not couples.
- **Coming Up:** Dated bookings with "Who's in?" RSVPs, an AI hype line, and a "Who's in?" share button. A booking stays here until 2 hours after its start.
- **Voting:** 1-5 stars per category; unscored categories are left out of averages. "Vote now" opens the star form directly (`voteOn`). Saving a vote also marks that person as having attended.
- **Sealed scores:** Once voting opens nobody sees anyone else's marks, the average or the verdict. Scores unseal when every member ticked as attending has voted (minimum two voters), or 24 hours after the booking start. (`isSealed`, `isRevealed`, `pendingVoters`)
- **The reveal:** When scores unseal, a full-screen reveal plays once per person per pub (drum roll, score count-up, each member's mark). It is triggered by the last vote, or from a banner on the main page. Seen reveals are stored in localStorage (`slc-reveals-seen`).
- **Ranking:** Pub score = mean of all marks in the ranked categories. **Chat Quality is recorded and shown but does not count** (`social: true` on the category; `RANKED`). A pub needs 3 raters (`MIN_RATERS`) to take a medal; fewer and it is listed under "Provisional". Visits to the same pub are linked by name (`pubKey`); the board ranks the latest visit and the pub page lists the others.
- **The asterisk:** A pub that scores 3.5 or more overall (or is in the top three) while averaging under 3 for Roast/Meal Quality or Meat/Hero Quantity keeps its score and rank but shows a red asterisk and a line saying why (`meatCaveat`; thresholds `MEAT_POOR_BELOW`, `GOOD_SCORE_FROM`). It appears on the ranked card, the pub page, the reveal and the shared verdict.
- **Ranked cards** are compact: medal, score, rater count, best and weakest category, AI verdict. Full category bars are on the pub page. A "category champions" strip sits above the rankings.
- **Sharing:** One share button per pub whose text depends on its stage: suggestion (candidate), invite (booking), nudge (sealed), verdict (revealed). Every share ends with `?pub=<id>`, which opens the app on that pub (`verdictText`, `followPubLink`). Open Graph tags give the link a preview card.
- **Members page:** About people only. Chips at the top switch the whole page between All time and a single year (`state.membersYear`); every award and table is labelled with its scope, because the same award can go to different people in different scopes. Awards (best chooser, harshest critic, soft touch, ever-present, contrarian), the chooser league, who marks hardest, attendance. Built from revealed visits only, so sealed marks never leak. Each award holder can add one line to brag or justify themselves (`says/{awardKey}/{member}`, **needs a database rule for `says`**); the line shows on the award card and feeds the yearly round-up.
- **Pub honours (Pubs page):** the strip above the rankings shows the winner of each category plus the most divisive pub. "The Year in Lunches" sits under the rankings: Pub of the Year, wooden spoon and an AI round-up stored at `summaries/_year_<year>`.
- **Photos:** One plate photo per person per visit, shrunk in the browser to about 1100px JPEG and stored as a data URL at `photos/{pubId}/{member}`. Loaded only for the pub being viewed. **Needs a database rule for the `photos` path**; without it the pub page says photos are not switched on.
- **Address lookup:** In the add and edit forms, entering a pub name lists matching addresses (also on the "Find address" button). It runs in the browser against Photon, then Nominatim as a fallback (both free OpenStreetMap services, no key), biased to the area around Farnham, pubs and restaurants first. Picking one fills the area field and stores `lat`/`lon` for Directions. The field stays editable for manual entry. Photon often fails to load on iPhone ("Load failed"), so in practice Nominatim does the work and it only matches exact words; the spelling check below covers typos.
- **AI text:** `/api/summarise` writes visit verdicts, pre-visit hype lines and the yearly round-up. It tries `claude-fable-5-2`, then `claude-opus-5-5`, then `claude-haiku-4-5-20251001` (the original, known-good model). Replies are streamed so the function gets Netlify's 60-second limit, and every reply carries `model` and `tried` so failures can be diagnosed. The client goes through `askSummariser`, which never throws and returns a readable reason; failures show under the round-up button and in Settings. A verdict is written when scores are revealed and rewritten when a later vote comes in.
- **Auto-update:** The app checks that it matches the deployed version: 3 seconds after opening, each time it returns to the foreground, and every 5 minutes. It fetches a fresh copy of the page and compares its code and styles with what is running; if they differ it reloads. It waits if a form is open, and reloads at most once per version. "Force Refresh All Users" in Settings is the manual override. **If the app is ever split into separate JS/CSS files, this check must hash those files instead.**
- **Admin mode:** Nick only, switched on in Settings. Edit or delete any pub, remove a member's scores, switch to any member.
- **Ask the club:** A search bar above the rankings opens a box for free-text questions ("which had the best pork?"). The app sends the club's records as text (`clubRecords`: every revealed visit with each member's marks and notes, plus bookings and candidates) to `/api/summarise` type `ask`, and shows the answer. Sealed visits are never sent.
- **Spelling check:** When the address lookup finds nothing, `/api/summarise` type `pubname` asks the model which real pub was meant; each suggestion is checked against the map and offered as "Did you mean". Picking a result also corrects the pub name in the form.
- **Diagnostics (admin only):** Every pub search, question asked and failure on any member's phone is written to `logs/` (**needs a database rule**). Admin Settings lists the latest 40. "Search details" under the address results shows only in admin mode.
- **Export/Import:** CSV export (copy to clipboard) and import (paste CSV, merges by pub name + date).
- **Real-time sync:** Firebase listeners update the UI live when anyone changes data. Listeners call `dataRender()`, which holds the redraw while a form is open, because `render()` rebuilds the whole page including the form.
- **Build stamp:** `BUILD` in `index.html` is shown at the foot of Settings and in the search log. Bump it with each deploy.

## Navigation
Three tabs: Pubs (main page), Members, Mine. "+ Pub" is a floating button on the main page. Settings is the cog in the header. The header chip switches between partners (`COUPLES`).

## Design system
- Dark pub theme: background `#1a1410`, cards `#2a2118`, accent gold `#d4a24e`
- Fonts: Playfair Display (headings), DM Sans (body)
- Mobile-first, works as iPhone home screen web app
- Icon: `slc-icon.png` (512x512), referenced via apple-touch-icon meta tag

## Files
- `index.html` - The entire app (single file)
- `netlify/functions/summarise.mjs` - `/api/summarise`: AI verdicts, hype lines and the yearly round-up (Anthropic API)
- `netlify.toml` - functions directory, cache headers, secret-scan setting
- `slc-icon.png` - App icon (512x512)
- `SLC_BRIEF.md` - This file

## Nick's preferences
- British spelling
- Iterative development - working v1 first, layer features
- Vanilla HTML/CSS/JS preferred for simple apps, no build step
- Work directly on `main`; a push to main is the deploy
- No em dashes in UI copy
- Firebase Realtime Database for shared data
- Netlify for hosting
