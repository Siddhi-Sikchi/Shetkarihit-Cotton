import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from './services/api';
import { listen, speak, sttSupported } from './services/voice';
import './advisor.css';

type Message = { role: 'user' | 'model'; text: string; source?: string | null; created_at?: string };
type History = { messages: Message[]; remaining: number; limit: number; geminiAvailable: boolean };
type Answer = { answer: { text: string; source: string; observationDate?: string }; remaining: number; limit: number };

export function AdvisorScreen({ language, onAccount }: { language: string; onAccount: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [remaining, setRemaining] = useState(10);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState('');
  const [geminiAvailable, setGeminiAvailable] = useState(true);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { api<History>('/advisor').then(data => { setMessages(data.messages); setRemaining(data.remaining); setGeminiAvailable(data.geminiAvailable); }).catch(error => setNotice(error.message)); }, []);
  useEffect(() => {
    if (remaining > 0) return;
    const timer = window.setInterval(() => { api<History>('/advisor').then(data => setRemaining(data.remaining)).catch(() => {}); }, 60_000);
    return () => window.clearInterval(timer);
  }, [remaining]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  async function send(value = draft, fromVoice = false) {
    const question = value.trim();
    if (!question || busy || remaining <= 0) return;
    const optimistic: Message = { role: 'user', text: question, created_at: new Date().toISOString() };
    setDraft(''); setNotice(''); setBusy(true);
    setMessages(current => [...current, optimistic]);
    try {
      const result = await api<Answer>('/advisor', 'POST', { question });
      setRemaining(result.remaining);
      setMessages(current => [...current, { role: 'model', text: result.answer.text, source: result.answer.source, created_at: new Date().toISOString() }]);
      if (fromVoice) speak(result.answer.text, language);
    } catch (error) {
      setMessages(current => current.filter(item => item !== optimistic));
      setDraft(question);
      setNotice(error instanceof Error ? error.message : 'उत्तर मिळाले नाही. पुन्हा प्रयत्न करा.');
      if (error instanceof Error && error.message.includes('10 advisor prompts')) setRemaining(0);
    } finally { setBusy(false); }
  }

  function startVoice() {
    if (!sttSupported()) { setNotice('या ब्राउझरमध्ये आवाजाने प्रश्न विचारता येत नाही. कृपया लिहून पाठवा.'); return; }
    setNotice(''); setListening(true);
    listen(language, {
      onInterim: setDraft,
      onResult: text => { setListening(false); void send(text, true); },
      onError: code => { setListening(false); setNotice(code === 'not-allowed' ? 'मायक्रोफोन परवानगी मिळाली नाही.' : 'आवाज ओळखता आला नाही. कृपया प्रश्न लिहा.'); },
      onEnd: () => setListening(false),
    });
  }
  function onSubmit(event: FormEvent) { event.preventDefault(); void send(); }

  return <section className="advisor-screen">
    <div className="advisor-intro"><span className="advisor-mark">✦</span><div><h2>शेती सल्लागार</h2><p>तुमचा प्रश्न लिहा किंवा आवाजाने विचारा</p></div><span className="advisor-remaining">{remaining}/10 शिल्लक</span></div>
    {!geminiAvailable && <p className="advisor-notice" role="status">Gemini API key backend मध्ये सेट केलेली नाही. सध्या कापूस बाजारभावाचे प्रश्न चालतील; इतर प्रश्नांसाठी व्यवस्थापकाने key सेट करावी.</p>}
    <div className="advisor-conversation" aria-live="polite">
      {!messages.length && <div className="advisor-empty"><div className="advisor-empty-icon">✦</div><h3>नमस्कार! काय मदत करू?</h3><p>शेतीविषयक प्रश्न विचारा. कापसाच्या बाजारभावासाठी जिल्हा लिहा.</p><div className="advisor-suggestions"><button onClick={() => void send('अकोला जिल्ह्यात कापसाचा भाव काय आहे?')}>अकोला कापूस भाव</button><button onClick={() => void send('कापसाचा ७ दिवसांचा दर अंदाज काय आहे?')}>कापूस दर अंदाज</button><button onClick={() => void send('कापूस पिकात पाने पिवळी का पडतात?')}>पाने पिवळी पडतात</button></div></div>}
      {messages.map((message, index) => <div key={`${message.created_at || index}-${index}`} className={`advisor-message ${message.role === 'user' ? 'advisor-user' : 'advisor-model'}`}>
        {message.role === 'model' && <span className="advisor-avatar">✦</span>}
        <div className="advisor-bubble"><p>{message.text}</p>{message.role === 'model' && <div className="advisor-answer-actions"><small>{message.source === 'cotton-model' ? 'पडताळलेला कापूस डेटा व मॉडेल' : 'Gemini सल्ला'}</small><button type="button" onClick={() => { if (!speak(message.text, language)) setNotice('या उपकरणावर उत्तर ऐकवता येत नाही.'); }} aria-label="उत्तर ऐका">🔊 ऐका</button></div>}</div>
      </div>)}
      {busy && <div className="advisor-message advisor-model"><span className="advisor-avatar">✦</span><div className="advisor-bubble advisor-thinking">उत्तर तयार होत आहे…</div></div>}
      <div ref={endRef} />
    </div>
    <div className="advisor-composer-wrap">{notice && <p className="advisor-notice" role="alert">{notice}</p>}<form className="advisor-composer" onSubmit={onSubmit}><button type="button" className="advisor-mic" aria-label="आवाजाने प्रश्न विचारा" aria-pressed={listening} onClick={startVoice} disabled={busy || remaining <= 0}>{listening ? '●' : '🎙'}</button><textarea aria-label="शेतीविषयक प्रश्न" placeholder={remaining ? 'तुमचा प्रश्न इथे लिहा…' : 'या तासातील १० प्रश्न पूर्ण झाले'} value={draft} onChange={event => setDraft(event.target.value)} rows={1} maxLength={1200} disabled={busy || remaining <= 0} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} /><button className="advisor-send" type="submit" aria-label="प्रश्न पाठवा" disabled={busy || remaining <= 0 || !draft.trim()}>➤</button></form><small className="advisor-caption">प्रति तास १० प्रश्न · दरांचे उत्तर तारीख व स्रोतासह दिले जाते</small></div>
    <nav className="ref-bottom-nav" aria-label="मुख्य नेव्हिगेशन"><button disabled>♧<small>पिके</small></button><button disabled>▥<small>बाजार भाव</small></button><button className="active" aria-current="page">✦<small>सल्लागार</small></button><button onClick={onAccount}>▣<small>माझे खाते</small></button></nav>
  </section>;
}
