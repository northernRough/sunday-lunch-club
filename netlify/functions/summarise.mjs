const DEFAULT_STYLE = "cheeky pub comedian, warm but with gentle digs, British humour, pub banter tone";

function buildPrompt(pubName, comments, score, chosenBy, attendance, chooserStats, style) {
  const tone = style || DEFAULT_STYLE;
  return `You're the house comedian for the Sunday Lunch Club — six mates who rate pubs for their Sunday roasts. Your style: ${tone}.

Write a single punchy, funny summary (max 40 words) for their visit to "${pubName}".

Overall score: ${score || "unrated"}/5
Chosen by: ${chosenBy || "unknown"}
Who turned up: ${attendance || "unknown"}
${chooserStats ? `${chosenBy}'s track record picking pubs: average ${chooserStats.avg}/5 across ${chooserStats.count} picks` : ""}

Their comments:
${comments.map(c => `${c.name}: "${c.comment}"`).join("\n")}

Reference the score. If the chooser picked a belter, give them credit. If it was rough, have a gentle dig. If people didn't turn up, note what they missed (or didn't miss). Just the summary text, nothing else.`;
}

// Summaries are written a handful of times a week, so the cost of the top-tier
// model is negligible. Try the best model first; if this API key cannot use it,
// drop to the next one down rather than leaving the card blank.
const MODELS = ["claude-fable-5-2", "claude-opus-5-5"];

async function callOnce(model, prompt, maxTokens) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens || 300,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) {
    const err = new Error(await res.text());
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  if (!text) throw new Error("Empty response from " + model);
  return text;
}

async function callModel(prompt, maxTokens) {
  let lastError;
  for (const model of MODELS) {
    try {
      return await callOnce(model, prompt, maxTokens);
    } catch (e) {
      lastError = e;
      // A bad key or a rate limit will fail the same way on every model
      if (e.status === 401 || e.status === 429) break;
    }
  }
  throw lastError;
}

export default async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const body = await req.json();

  // Upcoming pub anticipation (check BEFORE pubName since anticipation also has pubName)
  if (body.type === "anticipation") {
    const { pubName, chosenBy, chooserStats, attending, notAttending, totalMembers, style } = body;
    const tone = style || DEFAULT_STYLE;
    const prompt = `You're the house comedian for the Sunday Lunch Club — six mates who rate pubs for their Sunday roasts. Your style: ${tone}.

Write a single punchy, funny hype line (max 35 words) building anticipation for an upcoming visit to "${pubName || "a mystery pub (TBD)"}".

Chosen by: ${chosenBy || "not yet decided"}
${chooserStats ? `${chosenBy}'s track record: average ${chooserStats.avg}/5 across ${chooserStats.count} picks` : ""}
Confirmed going (${attending.length}/${totalMembers}): ${attending.length > 0 ? attending.join(", ") : "nobody yet"}
${notAttending.length > 0 ? `Not coming: ${notAttending.join(", ")}` : ""}

${attending.length === totalMembers ? "Everyone's in — full house!" : attending.length === 0 ? "Nobody's confirmed yet — tumbleweed." : `${totalMembers - attending.length} still to confirm.`}

Build excitement if lots are coming. Rib anyone who's not coming for what they'll miss. If the chooser has a great track record, hype it. If their record is dodgy, manage expectations with humour. If the pub is TBD, riff on the mystery. Just the hype line, nothing else.`;

    try {
      const summary = await callModel(prompt);
      return Response.json({ summary });
    } catch (e) {
      return Response.json({ error: e.message }, { status: 500 });
    }
  }

  // Year-in-review round-up
  if (body.type === "yearly") {
    const { year, finished, visits, best, worst, awards, style } = body;
    if (!visits || visits.length === 0) return Response.json({ summary: "" });
    const tone = style || DEFAULT_STYLE;
    const prompt = `You're the house comedian for the Sunday Lunch Club: six mates who rate pubs for their Sunday roasts. Your style: ${tone}.

Write the club's round-up of ${year}${finished ? "" : " so far"}, as if reading it out at the table. 90 to 130 words, two short paragraphs, British spelling.

The lunches, best first:
${visits.map((v) => `- ${v.name} (${v.date}): ${v.score}/5${v.chosenBy ? `, chosen by ${v.chosenBy}` : ""}${v.quip ? `. Verdict at the time: "${v.quip}"` : ""}`).join("\n")}

${best ? `Pub of the Year: ${best}` : ""}
${worst ? `Wooden spoon: ${worst}` : ""}
${awards && awards.length ? `Member awards:\n${awards.map((a) => "- " + a).join("\n")}` : ""}

Crown the Pub of the Year, give the wooden spoon a gentle dig, and name the members who earned an award. Use only the facts above. Just the round-up text, nothing else.`;
    try {
      return Response.json({ summary: await callModel(prompt, 500) });
    } catch (e) {
      return Response.json({ error: e.message }, { status: 500 });
    }
  }

  // Single pub summary
  if (body.pubName) {
    const { pubName, comments, score, chosenBy, attendance, chooserStats, style } = body;
    if (!comments || comments.length === 0) {
      return Response.json({ summary: "" });
    }
    try {
      const summary = await callModel(buildPrompt(pubName, comments, score, chosenBy, attendance, chooserStats, style));
      return Response.json({ summary });
    } catch (e) {
      return Response.json({ error: e.message }, { status: 500 });
    }
  }

  // Batch regenerate all summaries
  if (body.pubs) {
    const style = body.style;
    // Run them side by side: one at a time would outlast the function's time limit
    const results = {};
    await Promise.all(body.pubs.map(async (pub) => {
      if (!pub.comments || pub.comments.length === 0) return;
      try {
        results[pub.id] = await callModel(buildPrompt(pub.name, pub.comments, pub.score, pub.chosenBy, pub.attendance, pub.chooserStats, style));
      } catch (e) { /* skip failed ones */ }
    }));
    return Response.json({ summaries: results });
  }

  return Response.json({ error: "Invalid request" }, { status: 400 });
};

export const config = { path: "/api/summarise" };
