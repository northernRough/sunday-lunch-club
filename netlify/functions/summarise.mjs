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
// model is negligible. Models are tried best first. The last one is the model
// this app used originally, so there is always a known-good fallback if the API
// key cannot use the newer ones or they are too slow.
const DEFAULT_MODELS = ["claude-fable-5-2", "claude-opus-5-5", "claude-haiku-4-5-20251001"];
// Someone is waiting at a form for this one, so skip the slowest model
const QUICK_MODELS = ["claude-opus-5-5", "claude-haiku-4-5-20251001"];

// Responses are streamed, which gives the function Netlify's 60-second limit
// for streamed responses. Stay well inside it.
const TOTAL_BUDGET_MS = 45000;
const RESERVE_FOR_LAST_MS = 8000;

async function callOnce(model, prompt, maxTokens, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({ model, max_tokens: maxTokens || 300, messages: [{ role: "user", content: prompt }] }),
    });
    if (!res.ok) {
      let detail = await res.text();
      try { detail = JSON.parse(detail).error.message || detail; } catch {}
      const err = new Error(`HTTP ${res.status}: ${String(detail).slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    if (!text) throw new Error("empty response");
    return text;
  } catch (e) {
    if (e.name === "AbortError") { const err = new Error(`timed out after ${Math.round(timeoutMs / 1000)}s`); err.timedOut = true; throw err; }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Returns { text, model, tried }. Throws an error carrying .tried when every model fails.
async function callModel(prompt, maxTokens, models) {
  const MODELS = models || DEFAULT_MODELS;
  if (!process.env.ANTHROPIC_API_KEY) {
    const err = new Error("ANTHROPIC_API_KEY is not set in Netlify");
    err.tried = [];
    throw err;
  }
  const started = Date.now();
  const tried = [];
  for (let i = 0; i < MODELS.length; i++) {
    const model = MODELS[i];
    const last = i === MODELS.length - 1;
    const remaining = TOTAL_BUDGET_MS - (Date.now() - started);
    const budget = last ? remaining : remaining - RESERVE_FOR_LAST_MS;
    if (budget < 1500) { tried.push(`${model}: skipped, out of time`); continue; }
    const t0 = Date.now();
    try {
      const text = await callOnce(model, prompt, maxTokens, budget);
      tried.push(`${model}: ok in ${Date.now() - t0}ms`);
      return { text, model, tried };
    } catch (e) {
      tried.push(`${model}: ${e.message}`);
      // A bad key fails the same way on every model
      if (e.status === 401) break;
      // Too slow: go straight to the fastest model with the time that is left
      if (e.timedOut && !last) i = MODELS.length - 2;
    }
  }
  const err = new Error("No model could write this. " + tried.join(" | "));
  err.tried = tried;
  throw err;
}

// Stream the JSON reply. The leading space starts the stream at once; the body
// still parses as JSON. Errors come back in the body as { error, tried }.
function reply(work) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(enc.encode(" "));
      let out;
      try { out = await work(); }
      catch (e) { console.error("summarise failed:", e.message); out = { error: e.message, tried: e.tried || [] }; }
      controller.enqueue(enc.encode(JSON.stringify(out)));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export default async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  let body;
  try { body = await req.json(); }
  catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }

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

    return reply(async () => {
      const r = await callModel(prompt);
      return { summary: r.text, model: r.model, tried: r.tried };
    });
  }

  // Pub name the map search could not match: suggest what was meant.
  // The suggestions are only used as search terms and offered as "did you mean";
  // the app checks each against the map before showing an address.
  if (body.type === "pubname") {
    const query = String(body.query || "").slice(0, 80);
    if (query.length < 3) return Response.json({ suggestions: [] });
    const prompt = `A member of a Sunday lunch club based near Farnham, Surrey typed a pub name into a map search and nothing matched. The club eats at pubs across Surrey, Hampshire and West Sussex. The name may be misspelt, mistyped or incomplete.

They typed: "${query.replace(/"/g, "'")}"

Which real pubs did they most likely mean? Give up to 3, most likely first, each with its village or town. Prefer pubs in the club's area. Only include pubs you are confident exist.

Reply with JSON only, no other text: [{"name": "The Example Arms", "place": "Village"}]
If you cannot think of a real pub it could be, reply with [].`;
    return reply(async () => {
      const r = await callModel(prompt, 200, QUICK_MODELS);
      let suggestions = [];
      const m = r.text.match(/\[[\s\S]*\]/);
      if (m) {
        try {
          suggestions = JSON.parse(m[0])
            .filter((x) => x && typeof x.name === "string" && x.name.trim())
            .slice(0, 3)
            .map((x) => ({ name: x.name.trim().slice(0, 80), place: typeof x.place === "string" ? x.place.trim().slice(0, 60) : "" }));
        } catch {}
      }
      return { suggestions, model: r.model, tried: r.tried };
    });
  }

  // Ask the club: answer a free-text question from the club's own records
  if (body.type === "ask") {
    const question = String(body.question || "").slice(0, 300);
    const data = String(body.data || "").slice(0, 60000);
    if (question.length < 3) return Response.json({ answer: "" });
    const tone = body.style || DEFAULT_STYLE;
    const prompt = `You answer questions for the Sunday Lunch Club: six mates (${(body.members || []).join(", ")}) who rate pubs for their Sunday lunches. ${body.asker ? body.asker + " is asking." : ""}

Below are the club's complete records: every visit, each member's marks out of 5 by category, their written notes, who chose the pub and who attended. Chat Quality is about the company and does not count towards a pub's overall score.

<records>
${data}
</records>

Question: ${question}

Answer from the records only. Name the pubs and quote members' own notes where they are the evidence (for a question such as which had the best pork, the notes matter more than the category marks). Give dates when comparing visits. If the records do not contain the answer, say so plainly and say what they do show that is closest. Do not invent anything.

Keep it to 2 to 5 sentences, plain text with no headings or bullet points, British spelling. Tone: ${tone}, but accuracy comes first.`;
    return reply(async () => {
      const r = await callModel(prompt, 400);
      return { answer: r.text, model: r.model, tried: r.tried };
    });
  }

  // Year-in-review round-up
  if (body.type === "yearly") {
    const { year, finished, visits, best, worst, awards, style } = body;
    if (!visits || visits.length === 0) return Response.json({ summary: "", error: "No lunches to write about" });
    const tone = style || DEFAULT_STYLE;
    const prompt = `You're the house comedian for the Sunday Lunch Club: six mates who rate pubs for their Sunday roasts. Your style: ${tone}.

Write the club's round-up of ${year}${finished ? "" : " so far"}, as if reading it out at the table. 90 to 130 words, two short paragraphs, British spelling.

The lunches, best first:
${visits.map((v) => `- ${v.name} (${v.date}): ${v.score}/5${v.chosenBy ? `, chosen by ${v.chosenBy}` : ""}${v.quip ? `. Verdict at the time: "${v.quip}"` : ""}`).join("\n")}

${best ? `Pub of the Year: ${best}` : ""}
${worst ? `Wooden spoon: ${worst}` : ""}
${awards && awards.length ? `Member awards:\n${awards.map((a) => "- " + a).join("\n")}` : ""}

Crown the Pub of the Year, give the wooden spoon a gentle dig, and name the members who earned an award. Use only the facts above. Just the round-up text, nothing else.`;
    return reply(async () => {
      const r = await callModel(prompt, 500);
      return { summary: r.text, model: r.model, tried: r.tried };
    });
  }

  // Single pub summary
  if (body.pubName) {
    const { pubName, comments, score, chosenBy, attendance, chooserStats, style } = body;
    if (!comments || comments.length === 0) return Response.json({ summary: "" });
    return reply(async () => {
      const r = await callModel(buildPrompt(pubName, comments, score, chosenBy, attendance, chooserStats, style));
      return { summary: r.text, model: r.model, tried: r.tried };
    });
  }

  // Batch regenerate all summaries
  if (body.pubs) {
    const style = body.style;
    return reply(async () => {
      // Side by side: one at a time would outlast the function's time limit
      const summaries = {}, errors = [];
      let model = null;
      await Promise.all(body.pubs.map(async (pub) => {
        if (!pub.comments || pub.comments.length === 0) return;
        try {
          const r = await callModel(buildPrompt(pub.name, pub.comments, pub.score, pub.chosenBy, pub.attendance, pub.chooserStats, style));
          summaries[pub.id] = r.text;
          model = model || r.model;
        } catch (e) { errors.push(`${pub.name}: ${e.message}`); }
      }));
      return { summaries, model, errors };
    });
  }

  return Response.json({ error: "Invalid request" }, { status: 400 });
};

export const config = { path: "/api/summarise" };
