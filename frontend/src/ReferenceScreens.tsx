import type { Dispatch, FormEvent, ReactNode, SetStateAction } from 'react';
import './referenceScreens.css';

export type PlotDraft = { id?: string; name: string; area: string; crop: string; variety: string; soil: string };
export type FarmDraft = { name: string; area: string; water: string; irrigation: string; soil: string };
export type SummaryData = {
  user: { id?: string; mobile: string; email?: string | null };
  profile: { full_name: string | null; first_name?: string | null; last_name?: string | null; village: string | null; taluka?: string | null; district: string | null; preferred_language?: string | null } | null;
  farm: { farm_name: string; total_area_acres: number; primary_water_source?: string | null; irrigation_type?: string | null; soil_type?: string | null } | null;
  plots: { id?: string; plot_name: string; area_acres: number; crop_name: string; variety: string | null; soil_type?: string | null; actual_sowing_date?: string | null }[];
  expenses?: { id: string; category: string; amount: number; date: string; description: string | null; plot_id: string; plot_name: string; crop_name: string }[];
};

const waterLabels: Record<string, string> = { Well: 'विहीर', Borewell: 'बोअरवेल', Canal: 'कालवा', Rainfed: 'पावसावर आधारित' };
const irrigationLabels: Record<string, string> = { Drip: 'ठिबक', Sprinkler: 'तुषार', Flood: 'पाट पाणी', Rainfed: 'कोरडवाहू' };
const soilLabels: Record<string, string> = { 'Medium Black': 'काळी जमीन', 'Deep Black': 'खोल काळी जमीन', Red: 'लाल जमीन', 'Sandy Loam': 'वालुकामय जमीन' };
const blankPlot = (): PlotDraft => ({ name: '', area: '', crop: '', variety: '', soil: 'Medium Black' });

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="ob-field"><span>{label}</span>{children}{hint && <small className="ref-hint">{hint}</small>}</label>;
}
function Options({ value, onChange, choices }: { value: string; onChange: (value: string) => void; choices: [string, string][] }) {
  return <select value={value} onChange={event => onChange(event.target.value)}>{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>;
}

export function FarmScreen({ farm, setFarm, plots, setPlots, onSave, busy, error, saved, editing = false }: {
  farm: FarmDraft; setFarm: Dispatch<SetStateAction<FarmDraft>>;
  plots: PlotDraft[]; setPlots: Dispatch<SetStateAction<PlotDraft[]>>;
  onSave: (event: FormEvent) => void; busy: boolean; error: string; saved: boolean; editing?: boolean;
}) {
  const used = plots.reduce((total, plot) => total + (Number(plot.area) || 0), 0);
  const total = Number(farm.area) || 0;
  const percent = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  const changePlot = (index: number, key: keyof PlotDraft, value: string) => setPlots(current => current.map((plot, i) => i === index ? { ...plot, [key]: value } : plot));
  return <section className="ref-screen">
    {!editing && <><div className="ref-progress-head"><span>पायरी ३ पैकी ४ : शेतजमीन व पिके</span><strong>७५% पूर्ण</strong></div>
    <div className="ref-progress-track"><span style={{ width: '75%' }} /></div>
    <div className="ref-steps"><span>✓ खाते</span><span>✓ प्रोफाईल</span><strong>● शेतजमीन</strong><span>○ पूर्ण</span></div></>}
    <div className="ref-heading-icon">▤</div>
    <h2>{editing ? 'शेताचा तपशील बदला' : 'शेतजमीन व पीक माहिती'}</h2><p className="ob-sub">{editing ? 'तुमच्या शेताची व पिकांची माहिती दुरुस्त करा.' : 'अचूक कृषी सल्ल्यासाठी शेत आणि प्लॉटची माहिती भरा.'}</p>
    <form className="ob-stack" onSubmit={onSave}>
      <fieldset disabled={saved} className="ref-saved-fields">
      <div className="ob-card ob-stack"><div className="ref-card-title"><span>▤</span><div><small>कार्ड १: शेत तपशील</small><h3>शेताची सर्वसाधारण माहिती</h3></div></div>
        <Field label="शेताचे नाव *" hint="गाव किंवा ब्लॉकनुसार नाव दिल्यास लक्षात ठेवणे सोपे जाते."><input value={farm.name} onChange={event => setFarm({ ...farm, name: event.target.value })} placeholder="उदा. माझे मुख्य शेत" required /></Field>
        <Field label="एकूण क्षेत्र (एकर) *"><input type="number" min="0.1" step="0.1" value={farm.area} onChange={event => setFarm({ ...farm, area: event.target.value })} required /></Field>
        <Field label="पाण्याचा स्रोत"><Options value={farm.water} onChange={water => setFarm({ ...farm, water })} choices={Object.entries(waterLabels)} /></Field>
        <Field label="सिंचन पद्धत"><Options value={farm.irrigation} onChange={irrigation => setFarm({ ...farm, irrigation })} choices={Object.entries(irrigationLabels)} /></Field>
        <Field label="जमीन प्रकार"><Options value={farm.soil} onChange={soil => setFarm({ ...farm, soil })} choices={Object.entries(soilLabels)} /></Field>
      </div>
      <div className="ob-card ob-stack"><div className="ref-card-title"><span>♧</span><div><small>कार्ड २: प्लॉट व पीक माहिती</small><h3>प्लॉट व पिकांचा तपशील</h3></div><em>{plots.length} प्लॉट</em></div>
        {plots.map((plot, index) => <div className="ref-plot-card ob-stack" key={index}>
          <div className="ob-plot-title"><b>प्लॉट {index + 1}{plot.crop && ` · ${plot.crop}`}</b>{plots.length > 1 && (!editing || !plot.id) && <button type="button" onClick={() => setPlots(plots.filter((_, i) => i !== index))}>काढा</button>}</div>
          <Field label="प्लॉटचे नाव *"><input value={plot.name} onChange={event => changePlot(index, 'name', event.target.value)} placeholder="उदा. प्लॉट अ" required /></Field>
          <div className="ref-two-fields"><Field label="क्षेत्र (एकर) *"><input type="number" min="0.1" step="0.1" value={plot.area} onChange={event => changePlot(index, 'area', event.target.value)} required /></Field><Field label="पीक *"><input value={plot.crop} onChange={event => changePlot(index, 'crop', event.target.value)} placeholder="उदा. कापूस" required /></Field></div>
          <Field label="वाण / बियाणे"><input value={plot.variety} onChange={event => changePlot(index, 'variety', event.target.value)} placeholder="वाणाचे नाव" /></Field>
          <Field label="मातीचा प्रकार"><Options value={plot.soil} onChange={soil => changePlot(index, 'soil', soil)} choices={Object.entries(soilLabels)} /></Field>
        </div>)}
        <button type="button" className="ob-add" disabled={plots.length >= 20} onClick={() => setPlots([...plots, blankPlot()])}>＋ {editing ? 'नवीन प्लॉट जोडा' : 'दुसरा प्लॉट जोडा'}</button>
        <div className="ref-area"><div><span>नोंदवलेले क्षेत्र: {used.toFixed(1)} / {total.toFixed(1)} एकर</span><strong>{Math.max(0, total - used).toFixed(1)} एकर शिल्लक</strong></div><div className="ref-progress-track"><span style={{ width: `${percent}%` }} /></div></div>
      </div>
      </fieldset>
      {!editing && <div className="ref-advice-note"><span>♧</span><div><strong>पिकानुसार नियोजन</strong><p>प्लॉट निश्चित केल्याने प्रत्येक पिकाची नोंद वेगळी ठेवता येईल.</p></div></div>}
      {saved && <p className="ob-note">शेताची माहिती जतन झाली आहे. मागील पान तपासून पुढे जाऊ शकता.</p>}
      {error && <p className="ob-error" role="alert">{error}</p>}
      <button className="ob-primary" disabled={busy}>{busy ? 'कृपया थांबा…' : editing ? 'बदल जतन करा' : saved ? 'पुढे जा →' : 'शेती माहिती जतन करा आणि पुढे जा →'}</button>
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
