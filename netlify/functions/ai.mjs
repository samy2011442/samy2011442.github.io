// "Badee" answers on Netlify through Groq's free plan.
// Set GROQ_API_KEY in Netlify: Site configuration > Environment variables.
// Optional GROQ_MODELS: comma-separated model ids to try in order
// (when one model's daily limit runs out, the next one answers).

const DEFAULT_MODELS = [
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-20b",
  "allam-2-7b",
  "llama-3.1-8b-instant",
];
const SYS_MAX = 6000;  // keep requests small: free plans count tokens per minute
const MSG_MAX = 1000;

export default async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const key = process.env.GROQ_API_KEY;
  if (!key) return Response.json({ error: "no key" }, { status: 503 });
  let body;
  try { body = await req.json(); } catch { return Response.json({ error: "bad json" }, { status: 400 }); }
  const raw = Array.isArray(body.messages) ? body.messages : [];
  const sys = raw.filter((m) => m && m.role === "system").map((m) => String(m.content || "")).join("\n").slice(0, SYS_MAX);
  const rest = raw.filter((m) => m && (m.role === "user" || m.role === "assistant")).slice(-7)
    .map((m) => ({ role: m.role, content: String(m.content || "").slice(0, MSG_MAX) }));
  if (!rest.length || rest[rest.length - 1].role !== "user") return Response.json({ error: "no question" }, { status: 400 });
  const messages = (sys ? [{ role: "system", content: sys }] : []).concat(rest);

  const models = (process.env.GROQ_MODELS || "").split(",").map((s) => s.trim()).filter(Boolean);
  let busy = false;
  for (const model of models.length ? models : DEFAULT_MODELS) {
    let r;
    try {
      r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages, temperature: 0.6, max_tokens: 300 }),
      });
    } catch { continue; }
    if (r.status === 429) { busy = true; continue; }
    if (!r.ok) continue; // model missing or request too big for it: try the next
    const j = await r.json().catch(() => null);
    const text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (text && text.trim()) return Response.json({ text: text.replace(/<think>[\s\S]*?<\/think>/g, "").trim(), model });
  }
  return Response.json({ error: busy ? "limit reached" : "no answer" }, { status: busy ? 429 : 502 });
};
