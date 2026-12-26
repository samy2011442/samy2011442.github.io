// Voice for the Al Badayea guide on Netlify.
// The page sends {text, gender, lang}; this returns an MP3.
// Keys are set in Netlify: Site configuration > Environment variables.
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
