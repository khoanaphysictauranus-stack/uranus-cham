// Vercel serverless: nhận số liệu thống kê (không có SBD/tên), gọi Gemini, trả lời nhận xét.
// Cần biến môi trường GEMINI_API_KEY trên Vercel (Settings → Environment Variables).
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'Chưa cấu hình GEMINI_API_KEY' });
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.slice(0, 30000) : '';
  if (!prompt) return res.status(400).json({ error: 'Thiếu dữ liệu' });
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3 } }),
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: j?.error?.message || 'Gemini lỗi' });
    const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
    return res.status(200).json({ text });
  } catch (e) { return res.status(502).json({ error: String(e) }); }
}
