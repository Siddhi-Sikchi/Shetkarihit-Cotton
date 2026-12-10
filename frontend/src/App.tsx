import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api } from './services/api';
import { FarmScreen, SuccessScreen, SummaryScreen, type FarmDraft, type PlotDraft, type SummaryData } from './ReferenceScreens';
import { AdvisorScreen } from './AdvisorScreen';
import './onboarding.css';

type Step = 'welcome' | 'connect' | 'signin' | 'otp' | 'profile' | 'farm' | 'success' | 'summary' | 'advisor';
type Plot = PlotDraft;
type Me = SummaryData;
type Location = { lgd_code: number; name: string; name_local: string | null };
const blankPlot = (): Plot => ({ name: '', area: '', crop: '', variety: '', soil: 'Medium Black' });
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="ob-field"><span>{label}</span>{children}</label>; }
function Select({ value, onChange, choices }: { value: string; onChange: (v: string) => void; choices: [string, string][] }) { return <select value={value} onChange={e => onChange(e.target.value)}>{choices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>; }

export default function App() {
  const [step, setStep] = useState<Step>('welcome');
  const [me, setMe] = useState<Me | null>(null);
  const [mobile, setMobile] = useState('');
  const [code, setCode] = useState('');
  const [otpMode, setOtpMode] = useState<'register' | 'signin'>('register');
  const [developmentOtp, setDevelopmentOtp] = useState(false);
  const [loginPassword, setLoginPassword] = useState('');
  const [profile, setProfile] = useState({ name: '', email: '', password: '', language: 'mr', district: '', taluka: '', village: '' });
  const [farm, setFarm] = useState<FarmDraft>({ name: '', area: '', water: 'Well', irrigation: 'Drip', soil: 'Medium Black' });
  const [plots, setPlots] = useState<Plot[]>([blankPlot()]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [districts, setDistricts] = useState<Location[]>([]);
  const [talukas, setTalukas] = useState<Location[]>([]);
  const [villages, setVillages] = useState<Location[]>([]);
  const [localDemo, setLocalDemo] = useState(false);
  const [restoringSession, setRestoringSession] = useState(true);

  function go(next: Step) {
    if (window.history.state?.onboardingStep !== next) {
      window.history.pushState({ onboardingStep: next }, '', `#/${next}`);
    }
    setStep(next);
    window.scrollTo(0, 0);
  }
  function replaceStep(next: Step) {
    window.history.replaceState({ onboardingStep: next }, '', `#/${next}`);
    setStep(next);
  }
  useEffect(() => {
    window.history.replaceState({ onboardingStep: 'welcome' }, '', '#/welcome');
  }, []);
  useEffect(() => {
    const onBack = (event: PopStateEvent) => {
      const next = event.state?.onboardingStep as Step | undefined;
      if (!next || (!me && ['profile', 'farm', 'success', 'summary', 'advisor'].includes(next))) {
        replaceStep('welcome');
      } else {
        setStep(next);
      }
      window.scrollTo(0, 0);
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [me]);

  const destination = (data: Me): Step => data.farm ? 'summary' : data.profile?.full_name ? 'farm' : 'profile';
  function hydrateSavedFarm(data: Me) {
    if (!data.farm) return;
    setFarm({ name: data.farm.farm_name || '', area: String(data.farm.total_area_acres || ''), water: data.farm.primary_water_source || 'Well', irrigation: data.farm.irrigation_type || 'Drip', soil: data.farm.soil_type || 'Medium Black' });
    setPlots(data.plots.map(plot => ({ name: plot.plot_name, area: String(plot.area_acres), crop: plot.crop_name, variety: plot.variety || '', soil: plot.soil_type || 'Medium Black' })));
  }
  async function refresh() { const data = await api<Me>('/me'); setMe(data); hydrateSavedFarm(data); return data; }
  useEffect(() => { api<Me>('/me').then(data => { setMe(data); hydrateSavedFarm(data); setMobile(data.user.mobile.replace(/\D/g, '').slice(-10)); replaceStep(destination(data)); }).catch(() => {}).finally(() => setRestoringSession(false)); }, []);
  useEffect(() => { api<{ mode?: string }>('/health').then(data => setLocalDemo(data.mode === 'local-development')).catch(() => {}); }, []);
  useEffect(() => { if (seconds > 0) { const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000); return () => window.clearTimeout(timer); } }, [seconds]);
  useEffect(() => { if (step === 'profile') api<Location[]>('/locations?level=DISTRICT').then(setDistricts).catch(() => setDistricts([])); }, [step]);
  useEffect(() => { const parent = districts.find(x => x.name === profile.district); if (parent) api<Location[]>(`/locations?level=SUBDISTRICT&parent=${parent.lgd_code}`).then(setTalukas).catch(() => setTalukas([])); else setTalukas([]); }, [districts, profile.district]);
  useEffect(() => { const parent = talukas.find(x => x.name === profile.taluka); if (parent) api<Location[]>(`/locations?level=VILLAGE&parent=${parent.lgd_code}`).then(setVillages).catch(() => setVillages([])); else setVillages([]); }, [talukas, profile.taluka]);
  async function run(action: () => Promise<void>) { setBusy(true); setError(''); try { await action(); } catch (e) { setError(e instanceof Error ? e.message : 'काहीतरी चुकले.'); } finally { setBusy(false); } }
  const msisdn = `+91${mobile}`;
  function startOtp(e?: FormEvent, mode: 'register' | 'signin' = 'register') { e?.preventDefault(); if (mobile.length !== 10) return setError('१० अंकी मोबाईल क्रमांक टाका.'); void run(async () => { const result = await api<{ developmentOtp?: boolean }>('/otp/start', 'POST', { mobile: msisdn, mode }); setDevelopmentOtp(Boolean(result.developmentOtp)); setOtpMode(mode); setSeconds(60); go('otp'); }); }
  function verify(e: FormEvent) { e.preventDefault(); void run(async () => { await api('/otp/verify', 'POST', { mobile: msisdn, code }); go(destination(await refresh())); }); }
  function login(e: FormEvent) { e.preventDefault(); void run(async () => { await api('/login', 'POST', { mobile: msisdn, password: loginPassword }); go(destination(await refresh())); }); }
  function saveProfile(e: FormEvent) { e.preventDefault(); void run(async () => { await api('/profile', 'PUT', profile); await refresh(); go('farm'); }); }
  function saveFarm(e: FormEvent) { e.preventDefault(); if (me?.farm) { go('success'); return; } void run(async () => { await api('/farm', 'PUT', { ...farm, plots }); await refresh(); go('success'); }); }
  async function logout() { await api('/logout', 'POST'); setMe(null); replaceStep('welcome'); }
  const errorNode = error ? <p className="ob-error" role="alert">{error}</p> : null;

  if (restoringSession) return <div className="onboarding ob-restoring">खाते तपासत आहे…</div>;
  return <div className="onboarding">
    {step === 'welcome' ? <main className="ob-welcome"><div className="ob-welcome-photo" /><div className="ob-badge">✦ महाराष्ट्र डिजिटल कृषी सेवा</div><div className="ob-brand"><div className="ob-logo">♧</div><h1>शेतकरी हित</h1><strong>स्मार्ट शेती, योग्य निर्णय</strong><p>नमस्कार शेतकरी बंधूंनो! आपले सहर्ष स्वागत आहे.</p></div><div className="ob-welcome-bottom"><button className="ob-primary" onClick={() => { setError(''); go('connect'); }}>नवीन नोंदणी करा →</button><button className="ob-welcome-signin" onClick={() => { setError(''); go('signin'); }}>आधीच खाते आहे? साइन इन करा</button><small>१००% मोफत व सुरक्षित • डिजिटल कृषी सेवा</small></div></main> : <>
      <header className="ob-header"><button className="ob-back" type="button" aria-label="मागील पान" onClick={() => window.history.back()}>←</button><span className="ob-header-logo">♧</span><div><b>शेतकरी हित</b><small>महाराष्ट्र डिजिटल कृषी सेवा</small></div>{step === 'summary' && <button onClick={() => void logout()}>बाहेर पडा</button>}</header>
      <main className="ob-main"><div className="ob-trust">✓ सुरक्षित शेतकरी नोंदणी</div>
        {step === 'connect' && <><h2>नवीन शेतकरी नोंदणी</h2><p className="ob-sub">सुरुवात करण्यासाठी आपला मोबाईल क्रमांक पडताळा.</p><form className="ob-card ob-stack" onSubmit={startOtp}><Field label="मोबाईल क्रमांक *"><div className="ob-phone"><span>+91</span><input inputMode="numeric" autoComplete="tel-national" placeholder="9876543210" value={mobile} onChange={e => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))} required /></div></Field>{errorNode}<button className="ob-primary" disabled={busy}>{busy ? 'कृपया थांबा…' : 'ओटीपी पाठवा →'}</button><button type="button" className="ob-link" onClick={() => { setError(''); go('signin'); }}>आधीच खाते आहे? साइन इन करा</button></form></>}
        {step === 'signin' && <><h2>साइन इन करा</h2><p className="ob-sub">तुमचे खाते असल्यास मोबाईल क्रमांक वापरा.</p><form className="ob-card ob-stack" onSubmit={login}><Field label="मोबाईल क्रमांक *"><div className="ob-phone"><span>+91</span><input inputMode="numeric" autoComplete="tel-national" placeholder="9876543210" value={mobile} onChange={e => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))} required /></div></Field><button type="button" className="ob-primary" disabled={busy} onClick={() => startOtp(undefined, 'signin')}>{busy ? 'कृपया थांबा…' : 'ओटीपीने साइन इन करा →'}</button><Field label="पासवर्डने साइन इन करा"><input type="password" autoComplete="current-password" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} placeholder="पासवर्ड" /></Field>{errorNode}<button className="ob-secondary" disabled={busy || !loginPassword}>पासवर्डने साइन इन करा</button><button type="button" className="ob-link" onClick={() => { setError(''); go('connect'); }}>नवीन नोंदणी करा</button></form></>}
        {step === 'otp' && <><h2>मोबाईल क्रमांक पडताळणी</h2><div className="ob-card ob-stack"><div className="ob-mobile-line"><span>☎</span><div><small>{developmentOtp ? 'स्थानिक चाचणी क्रमांक' : 'ओटीपी पाठवला आहे'}</small><b>{msisdn}</b></div><button onClick={() => window.history.back()}>बदला</button></div><p>{developmentOtp ? 'चाचणी ओटीपी 123456 खाली भरा. या चाचणीत SMS पाठवला जात नाही.' : 'आम्ही पाठवलेला ६ अंकी संकेतशब्द खाली भरा.'}</p><form className="ob-stack" onSubmit={verify}><input className="ob-otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="••••••" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required /><div className="ob-resend"><span>पुन्हा पाठवा {seconds > 0 && `(${seconds}s)`}</span><button type="button" disabled={seconds > 0 || busy} onClick={() => startOtp(undefined, otpMode)}>पुन्हा पाठवा</button></div>{errorNode}<button className="ob-primary" disabled={busy || code.length !== 6}>पडताळणी करा आणि पुढे जा →</button></form></div><div className="ob-note">🔒 तुमचा मोबाईल क्रमांक सुरक्षितपणे पडताळला जातो.</div></>}
        {step === 'profile' && <><div className="ref-progress-head"><span>पायरी २ पैकी ४ : वैयक्तिक माहिती</span><strong>५०% पूर्ण</strong></div><div className="ref-progress-track"><span style={{ width: "50%" }} /></div><div className="ref-steps"><span>✓ खाते</span><strong>● प्रोफाईल</strong><span>○ शेतजमीन</span><span>○ पूर्ण</span></div><h2>शेतकरी प्रोफाईल</h2><form className="ob-stack" onSubmit={saveProfile}><section className="ob-card ob-stack"><h3>♙ वैयक्तिक माहिती</h3><Field label="शेतकऱ्याचे संपूर्ण नाव *"><input value={profile.name} onChange={e => setProfile({ ...profile, name: e.target.value })} required /></Field><Field label="नोंदणीकृत मोबाईल क्रमांक"><input value={msisdn} readOnly /></Field><Field label="ईमेल आयडी (ऐच्छिक)"><input type="email" value={profile.email} onChange={e => setProfile({ ...profile, email: e.target.value })} /></Field><Field label="पासवर्ड *"><input type="password" minLength={8} value={profile.password} onChange={e => setProfile({ ...profile, password: e.target.value })} required /></Field><Field label="अ‍ॅपची मुख्य भाषा"><Select value={profile.language} onChange={language => setProfile({ ...profile, language })} choices={[["mr","मराठी"],["en","English"]]} /></Field></section><section className="ob-card ob-stack"><h3>⌖ शेतकऱ्याचा पत्ता / गाव</h3><Field label="राज्य"><input value="महाराष्ट्र" readOnly /></Field><Field label="जिल्हा *">{districts.length ? <Select value={profile.district} onChange={district => setProfile({ ...profile, district, taluka: '', village: '' })} choices={[["","जिल्हा निवडा"],...districts.map(d => [d.name,d.name_local || d.name] as [string,string])]} /> : <input value={profile.district} onChange={e => setProfile({ ...profile, district: e.target.value })} required />}</Field><Field label="तालुका *">{talukas.length ? <Select value={profile.taluka} onChange={taluka => setProfile({ ...profile, taluka, village: '' })} choices={[["","तालुका निवडा"],...talukas.map(d => [d.name,d.name_local || d.name] as [string,string])]} /> : <input value={profile.taluka} onChange={e => setProfile({ ...profile, taluka: e.target.value })} required />}</Field><Field label="गाव *"><input list="ob-villages" value={profile.village} onChange={e => setProfile({ ...profile, village: e.target.value })} required /><datalist id="ob-villages">{villages.map(v => <option key={v.lgd_code} value={v.name}>{v.name_local}</option>)}</datalist></Field></section>{errorNode}<button className="ob-primary" disabled={busy}>माहिती जतन करा आणि पुढे जा →</button></form></>}
        {step === 'farm' && <FarmScreen farm={farm} setFarm={setFarm} plots={plots} setPlots={setPlots} onSave={saveFarm} busy={busy} error={error} saved={Boolean(me?.farm)} />}
        {step === 'success' && <SuccessScreen me={me} localDemo={localDemo} onContinue={() => go('summary')} />}
        {step === 'summary' && <SummaryScreen me={me} localDemo={localDemo} onAdvisor={() => go('advisor')} />}
        {step === 'advisor' && <AdvisorScreen language={me?.profile?.preferred_language || 'mr'} onAccount={() => go('summary')} />}
      </main></>}
  </div>;
}
