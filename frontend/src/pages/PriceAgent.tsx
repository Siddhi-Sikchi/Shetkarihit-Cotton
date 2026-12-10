import { useState, type FormEvent } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import { answerPriceQuestion } from '@/services/priceAgent';
import { listen, speak, sttSupported } from '@/services/voice';

interface Message { id: number; from: 'user' | 'agent'; text: string; language?: 'mr' | 'en' }

export default function PriceAgent() {
  const { lang } = useI18n();
  const { profile } = useAuth();
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [district, setDistrict] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function send(value = draft) {
    const question = value.trim();
    if (!question || busy) return;
    setDraft('');
    setBusy(true);
    setNotice(null);
    setMessages((items) => [...items, { id: Date.now(), from: 'user', text: question }]);
    try {
      const answer = await answerPriceQuestion(question, district, profile?.district ?? null, lang);
      setDistrict(answer.district);
      setMessages((items) => [...items, {
        id: Date.now() + 1, from: 'agent', text: answer.text, language: answer.language,
      }]);
    } catch {
      setMessages((items) => [...items, {
        id: Date.now() + 1, from: 'agent',
        text: 'Price data could not be loaded. Please try again when you are online.',
        language: 'en',
      }]);
    } finally { setBusy(false); }
  }

  function startVoice() {
    if (!sttSupported()) { setNotice('Speech input is unavailable in this browser. Please type your question.'); return; }
    setNotice(null);
    setListening(true);
    listen(lang, {
      onInterim: setDraft,
      onResult: (text) => { setDraft(text); setListening(false); void send(text); },
      onError: (code) => { setListening(false); setNotice(code === 'not-allowed'
        ? 'Microphone permission was declined.' : 'Speech input failed. Please type your question.'); },
      onEnd: () => setListening(false),
    });
  }

  function onSubmit(event: FormEvent) { event.preventDefault(); void send(); }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-6rem)] max-w-md flex-col px-4 pt-6">
      <header>
        <p className="eyebrow">Market intelligence</p>
        <h1 className="text-display">Price Agent</h1>
        <p className="mt-2 text-body text-ink-muted">Ask by text or voice about cotton prices and forecasts. Answers use verified observations and show their dates.</p>
      </header>

      <div className="mt-5 flex flex-wrap gap-2">
        {['Cotton price in Akola', 'कापसाचा भाव जळगावमध्ये', '7 day cotton forecast'].map((example) => (
          <button key={example} type="button" onClick={() => void send(example)} disabled={busy}
            className="rounded-pill border border-hairline bg-surface px-3 py-2 text-sm text-ink-muted">
            {example}
          </button>
        ))}
      </div>

      <div aria-live="polite" className="mt-5 flex-1 space-y-3 pb-5">
        {messages.map((message) => (
          <div key={message.id} className={`rounded-card p-4 text-body ${message.from === 'user'
            ? 'ml-8 bg-leaf text-canvas' : 'mr-8 border border-hairline bg-surface text-ink'}`}>
            <p className="whitespace-pre-line">{message.text}</p>
            {message.from === 'agent' && <button type="button" onClick={() => {
              if (!speak(message.text, message.language)) setNotice('Speech playback is unavailable on this device.');
            }} className="mt-3 text-sm font-medium text-leaf">Listen</button>}
          </div>
        ))}
        {busy && <p className="text-body text-ink-muted">Checking price data…</p>}
      </div>

      {notice && <p role="alert" className="mb-2 text-sm text-warn">{notice}</p>}
      <form onSubmit={onSubmit} className="sticky bottom-24 mb-4 flex gap-2 rounded-card border border-hairline bg-surface p-2">
        <input value={draft} onChange={(event) => setDraft(event.target.value)}
          aria-label="Ask Price Agent" placeholder="Ask about cotton prices…"
          className="field min-w-0 flex-1" />
        <button type="button" onClick={startVoice} aria-label="Speak your question" aria-pressed={listening}
          className="h-11 rounded-card px-3 text-leaf">{listening ? 'Listening…' : '🎙'}</button>
        <button type="submit" disabled={busy || !draft.trim()} className="h-11 rounded-card bg-leaf px-4 font-semibold text-canvas disabled:opacity-50">Send</button>
      </form>
    </div>
  );
}
