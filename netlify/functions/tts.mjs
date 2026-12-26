// Voice for the Al Badayea guide on Netlify.
// The page sends {text, gender, lang}; this returns an MP3.
// Keys are set in Netlify: Site configuration > Environment variables.
//   GROQ_API_KEY (same key as Badee) -> free Saudi Arabic and English voices (Orpheus), used if no ElevenLabs key
//   ELEVENLABS_API_KEY  (free plan, no card)            -> used if set
//   AZURE_SPEECH_KEY + AZURE_SPEECH_REGION (e.g. uaenorth) -> used if set and no ElevenLabs key
// Optional: ELEVENLABS_VOICE_M / ELEVENLABS_VOICE_F to pick other voices.

const MAX = 600; // characters per request, to save the monthly allowance

const AZ = {
  ar: { m: "ar-SA-HamedNeural", f: "ar-SA-ZariyahNeural" },
  en: { m: "en-US-AndrewNeural", f: "en-US-AvaNeural" },
  zh: { m: "zh-CN-YunxiNeural", f: "zh-CN-XiaoxiaoNeural" },
  hi: { m: "hi-IN-MadhurNeural", f: "hi-IN-SwaraNeural" },
  es: { m: "es-ES-AlvaroNeural", f: "es-ES-ElviraNeural" },
  fr: { m: "fr-FR-HenriNeural", f: "fr-FR-DeniseNeural" },
  bn: { m: "bn-IN-BashkarNeural", f: "bn-IN-TanishaaNeural" },
  pt: { m: "pt-BR-AntonioNeural", f: "pt-BR-FranciscaNeural" },
  ru: { m: "ru-RU-DmitryNeural", f: "ru-RU-SvetlanaNeural" },
  id: { m: "id-ID-ArdiNeural", f: "id-ID-GadisNeural" },
};


// Groq Orpheus: Saudi Arabic and English voices, 200 characters per request, WAV only.
const GV = { ar: { m: "fahad", f: "noura" }, en: { m: "troy", f: "hannah" } };
function chunks(t, max = 190) {
  const out = []; let rest = t;
  while (rest.length > max) {
    let cut = Math.max(rest.lastIndexOf("، ", max), rest.lastIndexOf(". ", max), rest.lastIndexOf("? ", max), rest.lastIndexOf("؟ ", max), rest.lastIndexOf(", ", max));
    if (cut < max * 0.4) cut = rest.lastIndexOf(" ", max);
    if (cut < 1) cut = max;
    out.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}
function wavParts(buf) {
  const b = new Uint8Array(buf), v = new DataView(buf); let p = 12, fmt = null, data = null;
  while (p + 8 <= b.length) {
    const id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]); let size = v.getUint32(p + 4, true);
    if (id === "fmt ") fmt = b.slice(p + 8, p + 8 + size);
    if (id === "data") { if (size === 0 || size === 0xffffffff || p + 8 + size > b.length) size = b.length - p - 8; data = b.slice(p + 8, p + 8 + size); break; }
    p += 8 + size + (size & 1);
  }
  return { fmt, data };
}
function joinWav(bufs) {
  const parts = bufs.map(wavParts).filter((x) => x.fmt && x.data);
  if (!parts.length) return null;
  const fmt = parts[0].fmt, len = parts.reduce((n, x) => n + x.data.length, 0);
  const out = new Uint8Array(12 + 8 + fmt.length + 8 + len), v = new DataView(out.buffer);
  const w = (o, s) => { for (let k = 0; k < 4; k++) out[o + k] = s.charCodeAt(k); };
  w(0, "RIFF"); v.setUint32(4, out.length - 8, true); w(8, "WAVE");
  w(12, "fmt "); v.setUint32(16, fmt.length, true); out.set(fmt, 20);
  let o = 20 + fmt.length; w(o, "data"); v.setUint32(o + 4, len, true); o += 8;
  for (const x of parts) { out.set(x.data, o); o += x.data.length; }
  return out;
}

const esc = (s) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);

export default async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  let body;
  try { body = await req.json(); } catch { return new Response("bad json", { status: 400 }); }
  const text = String(body.text || "").replace(/\s+/g, " ").trim().slice(0, MAX);
  if (!text) return new Response("no text", { status: 400 });
  const g = body.gender === "f" ? "f" : "m";
  const lang = String(body.lang || "ar").split("-")[0];

  const ek = process.env.ELEVENLABS_API_KEY;
  const ak = process.env.AZURE_SPEECH_KEY, ar = process.env.AZURE_SPEECH_REGION;
  let r;
  if (ek) {
    const voice = g === "f"
      ? process.env.ELEVENLABS_VOICE_F || "21m00Tcm4TlvDq8ikWAM"
      : process.env.ELEVENLABS_VOICE_M || "pNInz6obpgDQGcFmaJgB";
    r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": ek, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text, model_id: "eleven_flash_v2_5" }),
    });
  } else if (process.env.GROQ_API_KEY && GV[lang]) {
    const gk = process.env.GROQ_API_KEY, model = lang === "ar" ? "canopylabs/orpheus-arabic-saudi" : "canopylabs/orpheus-v1-english";
    const bufs = await Promise.all(chunks(text).map(async (input) => {
      const q = await fetch("https://api.groq.com/openai/v1/audio/speech", {
        method: "POST",
        headers: { Authorization: `Bearer ${gk}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, voice: GV[lang][g], input, response_format: "wav" }),
      });
      if (!q.ok) throw new Error("groq " + q.status + " " + (await q.text()).slice(0, 200));
      return q.arrayBuffer();
    })).catch((e) => { console.log(String(e)); return null; });
    const wav = bufs && joinWav(bufs);
    if (!wav) return new Response("voice service error", { status: 502 });
    return new Response(wav, { headers: { "Content-Type": "audio/wav", "Cache-Control": "public, max-age=86400" } });
  } else if (ak && ar) {
    const v = (AZ[lang] || AZ.en)[g];
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${v.slice(0, 5)}"><voice name="${v}">${esc(text)}</voice></speak>`;
    r = await fetch(`https://${ar}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": ak,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "badayea-guide",
      },
      body: ssml,
    });
  } else {
    return new Response("no voice key set", { status: 503 });
  }
  if (!r.ok) return new Response("voice service error " + r.status, { status: 502 });
  return new Response(await r.arrayBuffer(), {
    headers: { "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=86400" },
  });
};
