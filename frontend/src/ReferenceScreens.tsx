import type { Dispatch, FormEvent, ReactNode, SetStateAction } from 'react';
import './referenceScreens.css';

export type PlotDraft = { name: string; area: string; crop: string; variety: string; soil: string };
export type FarmDraft = { name: string; area: string; water: string; irrigation: string; soil: string };
export type SummaryData = {
  user: { id?: string; mobile: string };
  profile: { full_name: string | null; village: string | null; taluka?: string | null; district: string | null; preferred_language?: string | null } | null;
  farm: { farm_name: string; total_area_acres: number; primary_water_source?: string | null; irrigation_type?: string | null; soil_type?: string | null } | null;
  plots: { plot_name: string; area_acres: number; crop_name: string; variety: string | null; soil_type?: string | null }[];
};

const waterLabels: Record<string, string> = { Well: 'विहीर', Borewell: 'बोअरवेल', Canal: 'कालवा', Rainfed: 'पावसावर आधारित' };
const irrigationLabels: Record<string, string> = { Drip: 'ठिबक', Sprinkler: 'तुषार', Flood: 'पाट पाणी', Rainfed: 'कोरडवाहू' };
const soilLabels: Record<string, string> = { 'Medium Black': 'काळी जमीन', 'Deep Black': 'खोल काळी जमीन', Red: 'लाल जमीन', 'Sandy Loam': 'वालुकामय जमीन' };
const show = (value?: string | null, labels?: Record<string, string>) => value ? labels?.[value] || value : 'नोंदवलेले नाही';
const blankPlot = (): PlotDraft => ({ name: '', area: '', crop: '', variety: '', soil: 'Medium Black' });

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="ob-field"><span>{label}</span>{children}{hint && <small className="ref-hint">{hint}</small>}</label>;
}
function Options({ value, onChange, choices }: { value: string; onChange: (value: string) => void; choices: [string, string][] }) {
  return <select value={value} onChange={event => onChange(event.target.value)}>{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>;
}

export function FarmScreen({ farm, setFarm, plots, setPlots, onSave, busy, error, saved }: {
  farm: FarmDraft; setFarm: Dispatch<SetStateAction<FarmDraft>>;
  plots: PlotDraft[]; setPlots: Dispatch<SetStateAction<PlotDraft[]>>;
  onSave: (event: FormEvent) => void; busy: boolean; error: string; saved: boolean;
}) {
  const used = plots.reduce((total, plot) => total + (Number(plot.area) || 0), 0);
  const total = Number(farm.area) || 0;
  const percent = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  const changePlot = (index: number, key: keyof PlotDraft, value: string) => setPlots(current => current.map((plot, i) => i === index ? { ...plot, [key]: value } : plot));
  return <section className="ref-screen">
    <div className="ref-progress-head"><span>पायरी ३ पैकी ४ : शेतजमीन व पिके</span><strong>७५% पूर्ण</strong></div>
    <div className="ref-progress-track"><span style={{ width: '75%' }} /></div>
    <div className="ref-steps"><span>✓ खाते</span><span>✓ प्रोफाईल</span><strong>● शेतजमीन</strong><span>○ पूर्ण</span></div>
    <div className="ref-heading-icon">▤</div>
    <h2>शेतजमीन व पीक माहिती</h2><p className="ob-sub">अचूक कृषी सल्ल्यासाठी शेत आणि प्लॉटची माहिती भरा.</p>
    <form className="ob-stack" onSubmit={onSave}>
      <fieldset disabled={saved} className="ref-saved-fields">
      <div className="ob-card ob-stack"><div className="ref-card-title"><span>▤</span><div><small>कार्ड १: शेत तपशील</small><h3>शेताची सर्वसाधारण माहिती</h3></div></div>
        <Field label="शेताचे नाव *" hint="गाव किंवा ब्लॉकनुसार नाव दिल्यास लक्षात ठेवणे सोपे जाते."><input value={farm.name} onChange={event => setFarm({ ...farm, name: event.target.value })} placeholder="उदा. माझे मुख्य शेत" required /></Field>
        <Field label="एकूण क्षेत्र (एकर) *"><input type="number" min="0.1" step="0.1" value={farm.area} onChange={event => setFarm({ ...farm, area: event.target.value })} required /></Field>
        <Field label="पाण्याचा स्रोत"><Options value={farm.water} onChange={water => setFarm({ ...farm, water })} choices={Object.entries(waterLabels)} /></Field>
        <Field label="सिंचन पद्धत"><Options value={farm.irrigation} onChange={irrigation => setFarm({ ...farm, irrigation })} choices={Object.entries(irrigationLabels)} /></Field>
      </div>
      <div className="ob-card ob-stack"><div className="ref-card-title"><span>♧</span><div><small>कार्ड २: प्लॉट व पीक माहिती</small><h3>प्लॉट व पिकांचा तपशील</h3></div><em>{plots.length} प्लॉट</em></div>
        {plots.map((plot, index) => <div className="ref-plot-card ob-stack" key={index}>
          <div className="ob-plot-title"><b>प्लॉट {index + 1}{plot.crop && ` · ${plot.crop}`}</b>{plots.length > 1 && <button type="button" onClick={() => setPlots(plots.filter((_, i) => i !== index))}>काढा</button>}</div>
          <Field label="प्लॉटचे नाव *"><input value={plot.name} onChange={event => changePlot(index, 'name', event.target.value)} placeholder="उदा. प्लॉट अ" required /></Field>
          <div className="ref-two-fields"><Field label="क्षेत्र (एकर) *"><input type="number" min="0.1" step="0.1" value={plot.area} onChange={event => changePlot(index, 'area', event.target.value)} required /></Field><Field label="पीक *"><input value={plot.crop} onChange={event => changePlot(index, 'crop', event.target.value)} placeholder="उदा. कापूस" required /></Field></div>
          <Field label="वाण / बियाणे"><input value={plot.variety} onChange={event => changePlot(index, 'variety', event.target.value)} placeholder="वाणाचे नाव" /></Field>
          <Field label="मातीचा प्रकार"><Options value={plot.soil} onChange={soil => changePlot(index, 'soil', soil)} choices={Object.entries(soilLabels)} /></Field>
        </div>)}
        <button type="button" className="ob-add" onClick={() => setPlots([...plots, blankPlot()])}>＋ दुसरा प्लॉट जोडा</button>
        <div className="ref-area"><div><span>नोंदवलेले क्षेत्र: {used.toFixed(1)} / {total.toFixed(1)} एकर</span><strong>{Math.max(0, total - used).toFixed(1)} एकर शिल्लक</strong></div><div className="ref-progress-track"><span style={{ width: `${percent}%` }} /></div></div>
      </div>
      </fieldset>
      <div className="ref-advice-note"><span>♧</span><div><strong>पिकानुसार नियोजन</strong><p>प्लॉट निश्चित केल्याने प्रत्येक पिकाची नोंद वेगळी ठेवता येईल.</p></div></div>
      {saved && <p className="ob-note">शेताची माहिती जतन झाली आहे. मागील पान तपासून पुढे जाऊ शकता.</p>}
      {error && <p className="ob-error" role="alert">{error}</p>}
      <button className="ob-primary" disabled={busy}>{busy ? 'कृपया थांबा…' : saved ? 'पुढे जा →' : 'शेती माहिती जतन करा आणि पुढे जा →'}</button>
    </form>
  </section>;
}

export function SuccessScreen({ me, onContinue, localDemo }: { me: SummaryData | null; onContinue: () => void; localDemo: boolean }) {
  const firstPlot = me?.plots[0];
  return <section className="ref-success ref-screen">
    <div className="ref-progress-head"><span>नोंदणी टप्पा ४/४ पूर्ण</span><strong>१००% पूर्ण</strong></div><div className="ref-progress-track"><span style={{ width: '100%' }} /></div>
    <div className="ref-check">✓</div><span className="ref-verified">{localDemo ? 'स्थानिक चाचणी' : '✓ सत्यापित'}</span>
    <h2>अभिनंदन! आपले खाते व प्रोफाईल यशस्वीरित्या तयार झाले!</h2><p className="ob-sub">शेतकरी हित डिजिटल कृषी सेवेमध्ये आपले स्वागत आहे.</p>
    <div className="ref-id-card"><div className="ref-id-top"><span>▣</span><div><small>शेतकरी डिजिटल ओळखपत्र</small><strong>आपली डिजिटल शेती नोंद</strong></div><span>♧</span></div><div className="ref-id-body"><h3>{me?.profile?.full_name || 'शेतकरी'}</h3><p>{me?.user.mobile} <span>{localDemo ? 'चाचणी क्रमांक' : '✓ सत्यापित'}</span></p><div className="ref-id-grid"><div><small>गाव व जिल्हा</small><strong>{me?.profile?.village || '—'}, {me?.profile?.district || '—'}</strong></div><div><small>नोंदणीकृत पीक</small><strong>{firstPlot?.crop_name || '—'}</strong></div><div><small>शेताचे क्षेत्र</small><strong>{me?.farm?.total_area_acres || 0} एकर</strong></div></div></div></div>
    <div className="ob-card ref-services"><div className="ref-card-title"><span>✦</span><div><h3>सुरु झालेली वैशिष्ट्ये</h3><small>आपल्या शेतजमिनीची नोंद</small></div><em>३ विभाग</em></div><div className="ref-service-row"><span>♙</span><div><strong>शेतकरी प्रोफाईल</strong><small>नाव, मोबाईल आणि पत्ता जतन झाला</small></div><b>✓</b></div><div className="ref-service-row"><span>▤</span><div><strong>शेतजमीन तपशील</strong><small>{me?.farm?.farm_name || 'मुख्य शेत'} · {me?.farm?.total_area_acres || 0} एकर</small></div><b>✓</b></div><div className="ref-service-row"><span>♧</span><div><strong>प्लॉट व पीक नोंद</strong><small>{me?.plots.length || 0} प्लॉट नोंदवले</small></div><b>✓</b></div></div>
    <button className="ob-primary" onClick={onContinue}>मुख्य डॅशबोर्डवर जा →</button>
    <p className="ref-footnote">आपली माहिती आपल्या शेतकरी खात्यात सुरक्षितपणे जतन झाली आहे.</p>
  </section>;
}

export function SummaryScreen({ me, localDemo, onAdvisor }: { me: SummaryData | null; localDemo: boolean; onAdvisor: () => void }) {
  const profile = me?.profile;
  const farm = me?.farm;
  const firstPlot = me?.plots[0];
  const area = me?.plots.reduce((sum, plot) => sum + Number(plot.area_acres), 0) || 0;
  return <section className="ref-summary ref-screen">
    <div className="ref-summary-title"><span className="ref-heading-icon">▣</span><div><small>माझे खाते</small><h2>शेतकरी माहिती</h2></div></div>
    <div className="ref-profile-hero"><div className="ref-avatar">{profile?.full_name?.trim().slice(0, 1) || 'श'}</div><div><small>नोंदणीकृत शेतकरी</small><h3>{profile?.full_name || 'शेतकरी'}</h3><p>{me?.user.mobile} <span>{localDemo ? 'स्थानिक चाचणी' : '✓ सत्यापित'}</span></p></div></div>
    <div className="ob-card ref-detail-card"><div className="ref-card-title"><span>♙</span><div><h3>शेतकरी माहिती</h3><small>आपल्या खात्याचा तपशील</small></div></div>
      <Detail icon="⌖" label="पत्ता" primary={[profile?.village, profile?.taluka].filter(Boolean).join(', ') || 'नोंदवलेले नाही'} secondary={[profile?.district, 'महाराष्ट्र'].filter(Boolean).join(' · ')} />
      <Detail icon="♧" label="मुख्य पीक व जमीन" primary={firstPlot?.crop_name || 'नोंदवलेले नाही'} secondary={`${area.toFixed(1)} एकर · ${me?.plots.length || 0} प्लॉट`} />
      <Detail icon="▤" label="मुख्य शेत" primary={farm?.farm_name || 'नोंदवलेले नाही'} secondary={`${farm?.total_area_acres || 0} एकर एकूण क्षेत्र`} />
      <Detail icon="अ" label="भाषा" primary={profile?.preferred_language === 'en' ? 'English' : 'मराठी'} />
    </div>
    <div className="ob-card ref-detail-card"><div className="ref-card-title"><span>▤</span><div><h3>शेताचा तपशील</h3><small>{farm?.farm_name || 'मुख्य शेत'}</small></div></div>
      <Detail icon="◈" label="जमीन प्रकार" primary={show(farm?.soil_type || firstPlot?.soil_type, soilLabels)} />
      <Detail icon="◉" label="पाण्याचा स्रोत" primary={show(farm?.primary_water_source, waterLabels)} />
      <Detail icon="≋" label="सिंचन सुविधा" primary={show(farm?.irrigation_type, irrigationLabels)} />
      {me?.plots.map((plot, index) => <Detail key={index} icon="♧" label={plot.plot_name} primary={plot.crop_name} secondary={`${plot.area_acres} एकर${plot.variety ? ` · ${plot.variety}` : ''}`} />)}
    </div>
    <div className="ob-card ref-detail-card"><div className="ref-card-title"><span>▧</span><div><h3>खर्च नोंद वही</h3><small>पिकाचा खर्च</small></div></div><p className="ref-empty">खर्चाची नोंद अजून उपलब्ध नाही.</p></div>
    <nav className="ref-bottom-nav" aria-label="मुख्य नेव्हिगेशन"><button disabled>♧<small>पिके</small></button><button disabled>▥<small>बाजार भाव</small></button><button onClick={onAdvisor}>✦<small>सल्लागार</small></button><button className="active" aria-current="page">▣<small>माझे खाते</small></button></nav>
  </section>;
}

function Detail({ icon, label, primary, secondary }: { icon: string; label: string; primary: string; secondary?: string }) {
  return <div className="ref-detail-row"><span>{icon}</span><div><small>{label}</small><strong>{primary}</strong>{secondary && <em>{secondary}</em>}</div></div>;
}
