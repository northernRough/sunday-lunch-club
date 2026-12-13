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
const MODELS = ["claude-fable-5-2", "claude-opus-5-5", "claude-haiku-4-5-20251001"];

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
async function callModel(prompt, maxTokens) {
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
