const SYSTEM_INSTRUCTION = `You are ShetkariHit's farming advisor for Maharashtra. Reply in the farmer's language (Marathi or English). Be concise, practical, and clear. Use the supplied profile location only as context. Do not invent current weather, crop prices, government eligibility, field measurements, or facts you have not been given. The application handles market rate questions separately using its own dated cotton dataset. For pesticide dosage, chemical mixing, or other potentially harmful actions, ask for the crop, growth stage, pest, and product label; do not guess a dosage. Explain uncertainty when it matters.`;

export async function askGemini({ question, history = [], profile = {} }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error('Gemini API key is not configured on the backend.'), { status: 503 });
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  if (!/^[a-z0-9.-]+$/i.test(model)) throw new Error('Invalid GEMINI_MODEL');
  const context = [profile.district, profile.taluka, profile.village].filter(Boolean).join(', ');
  const previous = history.slice(-6).filter(message => ['user', 'model'].includes(message.role) && typeof message.text === 'string').map(message => ({ role: message.role, parts: [{ text: message.text.slice(0, 1200) }] }));
  const contents = [...previous, { role: 'user', parts: [{ text: `${context ? `Farmer location: ${context}.\n` : ''}Question: ${question}` }] }];
  let response;
  try {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] }, contents, generationConfig: { temperature: 0.3, maxOutputTokens: 1024 } }),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw Object.assign(new Error('Gemini is temporarily unavailable. Please try again.'), { status: 502 });
  }
  if (!response.ok) {
    throw Object.assign(new Error(response.status === 429 ? 'Gemini is busy. Please try later.' : 'Gemini could not answer right now.'), { status: 502 });
  }
  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('').trim();
  if (!text) throw Object.assign(new Error('Gemini returned no answer. Please try a different question.'), { status: 502 });
  return { text: text.slice(0, 6000), source: 'gemini' };
}
