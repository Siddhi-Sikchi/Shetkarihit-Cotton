import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from './services/api';
import { listen, speak, sttSupported } from './services/voice';
import './summary.css';
import './advisor.css';
import './advisor-layout.css';

type Category = 'price' | 'other';
type Message = { role: 'user' | 'model'; text: string; source?: string | null; created_at?: string };
type Chat = { id: string; title: string; updated_at: string };
type History = { chats: Chat[]; chatId: string | null; messages: Message[]; remaining: number; geminiAvailable: boolean };
type Answer = { answer: { text: string; source: string }; chatId: string; remaining: number };

export function AdvisorScreen({ language, onCrops, onMarket, onAccount }: { language: string; onCrops: () => void; onMarket: () => void; onAccount: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>('price');
  const [draft, setDraft] = useState('');
  const [remaining, setRemaining] = useState(10);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [geminiAvailable, setGeminiAvailable] = useState(true);
  const conversationRef = useRef<HTMLDivElement>(null);

  function applyHistory(data: History) {
    setChats(data.chats);
    setChatId(data.chatId);
    setMessages(data.messages);
    setRemaining(data.remaining);
    setGeminiAvailable(data.geminiAvailable);
  }
  useEffect(() => { api<History>('/advisor').then(applyHistory).catch(error => setNotice(error.message)); }, []);
  useEffect(() => {
    if (remaining > 0) return;
    const timer = window.setInterval(() => { api<History>('/advisor?chatId=' + (chatId || 'new')).then(data => setRemaining(data.remaining)).catch(() => {}); }, 60_000);
    return () => window.clearInterval(timer);
  }, [remaining, chatId]);
  useEffect(() => { const panel = conversationRef.current; if (panel) panel.scrollTop = panel.scrollHeight; }, [messages, busy]);

  async function openChat(id: string) {
    if (busy) return;
    setNotice('');
    try { applyHistory(await api<History>('/advisor?chatId=' + encodeURIComponent(id))); setHistoryOpen(false); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'गप्पा उघडता आल्या नाहीत.'); }
  }
  function newChat() { if (busy) return; setChatId(null); setMessages([]); setDraft(''); setNotice(''); setHistoryOpen(false); }
  async function deleteChat(id: string) {
    if (busy || deletingId || !window.confirm('ही गप्पा कायमची हटवायची आहे का?')) return;
    setDeletingId(id);
    setHistoryError('');
    try {
      await api<{ deleted: boolean }>('/advisor?chatId=' + encodeURIComponent(id), 'DELETE');
      const next = await api<History>('/advisor?chatId=' + (id === chatId ? 'new' : encodeURIComponent(chatId || 'new')));
      applyHistory(next);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'गप्पा हटवता आल्या नाहीत.');
    } finally { setDeletingId(null); }
  }

  async function send(value = draft, fromVoice = false, chosenCategory = category) {
    const question = value.trim();
    if (!question || busy) return;
    if (chosenCategory === 'other' && remaining <= 0) { setNotice('या तासातील १० इतर माहितीचे प्रश्न पूर्ण झाले. नंतर पुन्हा विचारा किंवा किंमत माहिती निवडा.'); return; }
    const optimistic: Message = { role: 'user', text: question, created_at: new Date().toISOString() };
    setDraft(''); setNotice(''); setBusy(true);
    setMessages(current => [...current, optimistic]);
    try {
      const result = await api<Answer>('/advisor', 'POST', { question, category: chosenCategory, chatId });
      setRemaining(result.remaining);
      setChatId(result.chatId);
      setMessages(current => [...current, { role: 'model', text: result.answer.text, source: result.answer.source, created_at: new Date().toISOString() }]);
      if (fromVoice) speak(result.answer.text, language);
      try { applyHistory(await api<History>('/advisor?chatId=' + encodeURIComponent(result.chatId))); }
      catch { /* Keep the sent answer visible if history refresh fails. */ }
    } catch (error) {
      setMessages(current => current.filter(item => item !== optimistic));
      setDraft(question);
      setNotice(error instanceof Error ? error.message : 'उत्तर मिळाले नाही. पुन्हा प्रयत्न करा.');
      if (error instanceof Error && error.message.includes('10 other-information')) setRemaining(0);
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
  const blocked = busy || (category === 'other' && remaining <= 0);

  return <section className="advisor-screen">
    <header className="summary-app-header advisor-brand-header"><div className="summary-brand"><span className="summary-brand-icon"><span className="material-symbols-outlined" aria-hidden="true">agriculture</span></span><div><strong>शेतकरी हित</strong><small>महाराष्ट्र डिजिटल कृषी सेवा</small></div></div><button type="button" className="advisor-menu" onClick={() => setHistoryOpen(true)} aria-label="जतन केलेल्या गप्पा" aria-expanded={historyOpen}><span className="material-symbols-outlined" aria-hidden="true">menu</span></button></header>
    {historyOpen && <div className="advisor-history-overlay" onClick={() => setHistoryOpen(false)}><aside className="advisor-history" onClick={event => event.stopPropagation()} aria-label="जतन केलेल्या गप्पा"><div className="advisor-history-head"><h3>मागील गप्पा</h3><button onClick={() => setHistoryOpen(false)} aria-label="बंद करा">×</button></div><button className="advisor-new-chat" onClick={newChat}>＋ नवीन गप्पा</button>{historyError && <p className="advisor-history-error" role="alert">{historyError}</p>}<div className="advisor-history-list">{chats.length ? chats.map(chat => <div key={chat.id} className={'advisor-history-row ' + (chat.id === chatId ? 'selected' : '')}><button className="advisor-history-open" onClick={() => void openChat(chat.id)} disabled={Boolean(deletingId)}><span>{chat.title}</span><small>{new Date(chat.updated_at).toLocaleDateString('mr-IN')}</small></button><button className="advisor-history-delete" type="button" aria-label={`${chat.title} गप्पा हटवा`} title="गप्पा हटवा" onClick={() => void deleteChat(chat.id)} disabled={busy || Boolean(deletingId)}>{deletingId === chat.id ? '…' : '✕'}</button></div>) : <p>अजून गप्पा जतन झालेल्या नाहीत.</p>}</div></aside></div>}
    {!geminiAvailable && <p className="advisor-notice" role="status">इतर माहितीची उत्तरे देण्यासाठी Gemini API key backend मध्ये सेट करावी लागेल. कापूस बाजारभावाचे प्रश्न सध्या विचारू शकता.</p>}
    <div className="advisor-conversation" ref={conversationRef} aria-live="polite">
      {!messages.length && <div className="advisor-empty"><div className="advisor-empty-icon">✦</div><h3>नमस्कार! काय मदत करू?</h3><p>बाजारभावासाठी “किंमत माहिती” किंवा शेती सल्ल्यासाठी “इतर माहिती” निवडा.</p><div className="advisor-suggestions"><button onClick={() => { setCategory('price'); void send('अकोला जिल्ह्यात कापसाचा भाव काय आहे?', false, 'price'); }}>अकोला कापूस भाव</button><button onClick={() => { setCategory('price'); void send('कापसाचा ७ दिवसांचा दर अंदाज काय आहे?', false, 'price'); }}>कापूस दर अंदाज</button><button onClick={() => { setCategory('other'); void send('कापूस पिकात पाने पिवळी का पडतात?', false, 'other'); }}>पाने पिवळी पडतात</button></div></div>}
      {messages.map((message, index) => <div key={String(message.created_at || index) + '-' + index} className={'advisor-message ' + (message.role === 'user' ? 'advisor-user' : 'advisor-model')}>
        {message.role === 'model' && <span className="advisor-avatar">✦</span>}
        <div className="advisor-bubble"><p>{message.text}</p>{message.role === 'model' && <div className="advisor-answer-actions"><small>{message.source === 'cotton-model' ? 'पडताळलेला कापूस डेटा व मॉडेल' : 'Gemini सल्ला'}</small><button type="button" onClick={() => { if (!speak(message.text, language)) setNotice('या उपकरणावर उत्तर ऐकवता येत नाही.'); }} aria-label="उत्तर ऐका">🔊 ऐका</button></div>}</div>
      </div>)}
      {busy && <div className="advisor-message advisor-model"><span className="advisor-avatar">✦</span><div className="advisor-bubble advisor-thinking">उत्तर तयार होत आहे…</div></div>}
    </div>
    <div className="advisor-composer-wrap">{notice && <p className="advisor-notice" role="alert">{notice}</p>}<form className="advisor-composer" onSubmit={onSubmit}><textarea aria-label="शेतीविषयक प्रश्न" placeholder={category === 'price' ? 'कापसाचा बाजारभाव विचारा…' : remaining ? 'तुमचा प्रश्न इथे लिहा…' : 'या तासातील १० प्रश्न पूर्ण झाले'} value={draft} onChange={event => setDraft(event.target.value)} rows={2} maxLength={1200} disabled={blocked} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} /><div className="advisor-composer-controls"><button type="button" className="advisor-mic" aria-label="आवाजाने प्रश्न विचारा" aria-pressed={listening} onClick={startVoice} disabled={blocked}>{listening ? '●' : '🎙'}</button><select className="advisor-category" aria-label="प्रश्नाचा प्रकार" value={category} onChange={event => setCategory(event.target.value as Category)} disabled={busy}><option value="price">किंमत माहिती</option><option value="other">इतर माहिती</option></select><button className="advisor-send" type="submit" aria-label="प्रश्न पाठवा" disabled={blocked || !draft.trim()}>➤</button></div></form><small className="advisor-caption">{category === 'price' ? 'किंमत माहिती: आपल्या कापूस डेटासेटमधून उत्तर' : 'इतर माहिती: या तासात ' + remaining + '/10 प्रश्न शिल्लक'}</small></div>
    <nav className="ref-bottom-nav" aria-label="मुख्य नेव्हिगेशन"><button onClick={onCrops}>♧<small>पिके</small></button><button onClick={onMarket}>▥<small>बाजार भाव</small></button><button className="active" aria-current="page">✦<small>सल्लागार</small></button><button onClick={onAccount}>▣<small>माझे खाते</small></button></nav>
  </section>;
}
