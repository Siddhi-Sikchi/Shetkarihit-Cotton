import type { SummaryData } from './ReferenceScreens';
import './pik.css';

type Props = {
  me: SummaryData | null;
  onAdvisor: () => void;
  onMarket: () => void;
  onAccount: () => void;
};

function Icon({ name }: { name: string }) {
  return <span className="material-symbols-outlined" aria-hidden="true">{name}</span>;
}

export function WelcomeAnimation({ name, startup = false }: { name: string; startup?: boolean }) {
  return <section className="pik-welcome" role="status" aria-live="polite">
    <div className="pik-welcome-art"><span className="pik-welcome-sun" /><span className="pik-welcome-field"><Icon name="potted_plant" /></span><span className="pik-welcome-leaf leaf-one" /><span className="pik-welcome-leaf leaf-two" /></div>
    <p>शेतकरी हित मध्ये स्वागत आहे</p>
    <h1>नमस्कार, {name}!</h1>
    <span>{startup ? 'स्मार्ट शेती, योग्य निर्णय' : 'तुमची पिके आणि शेतीची माहिती पाहूया'}</span>
    <div className="pik-welcome-progress" />
  </section>;
}

export function PikScreen({ me, onAdvisor, onMarket, onAccount }: Props) {
  const name = me?.profile?.full_name?.trim().split(/\s+/)[0] || me?.profile?.first_name || 'शेतकरी';
  const plots = me?.plots || [];
  const cropCount = new Set(plots.map(plot => plot.crop_name).filter(Boolean)).size;
  const totalArea = Number(me?.farm?.total_area_acres || 0);

  return <section className="pik-page">
    <header className="summary-app-header"><div className="summary-brand"><span className="summary-brand-icon"><Icon name="agriculture" /></span><div><strong>शेतकरी हित</strong><small>महाराष्ट्र डिजिटल कृषी सेवा</small></div></div><button type="button" className="summary-profile-button" onClick={onAccount} aria-label="माझे खाते पहा">{name.slice(0, 1)}</button></header>
    <div className="pik-content">
      <section className="pik-hero"><div><small>तुमची शेती, तुमचा निर्णय</small><h1>नमस्कार, {name}!</h1><p>तुमच्या पिकांची माहिती आणि शेती सल्ला येथे पाहा.</p></div><Icon name="potted_plant" /></section>
      <div className="pik-stats"><div><Icon name="grid_view" /><strong>{plots.length.toLocaleString('mr-IN')}</strong><small>नोंदवलेले प्लॉट</small></div><div><Icon name="eco" /><strong>{cropCount.toLocaleString('mr-IN')}</strong><small>पिकांचे प्रकार</small></div><div><Icon name="landscape" /><strong>{totalArea.toLocaleString('mr-IN', { maximumFractionDigits: 1 })}</strong><small>एकूण एकर</small></div></div>
      <div className="pik-section-heading"><div><small>माझी शेती</small><h2>माझी पिके</h2></div><span>{plots.length} प्लॉट</span></div>
      {plots.length ? <div className="pik-plot-list">{plots.map((plot, index) => <article className="pik-plot-card" key={index}><div className="pik-plot-icon"><Icon name="psychiatry" /></div><div className="pik-plot-details"><small>{plot.plot_name || `प्लॉट ${index + 1}`}</small><h3>{plot.crop_name || 'पीक नोंदवलेले नाही'}</h3><p>{Number(plot.area_acres).toLocaleString('mr-IN', { maximumFractionDigits: 1 })} एकर{plot.variety ? ` • ${plot.variety}` : ''}</p></div><button type="button" onClick={onAdvisor} aria-label={`${plot.crop_name || 'पीक'} बाबत सल्ला विचारा`}><Icon name="arrow_forward" /></button></article>)}</div> : <div className="pik-empty"><Icon name="potted_plant" /><h3>अजून पिकांची नोंद नाही</h3><p>तुमच्या खात्यात शेतीची माहिती जतन झाल्यावर पिके येथे दिसतील.</p></div>}
      <section className="pik-advice-card"><div className="pik-advice-icon"><Icon name="support_agent" /></div><div><h2>शेतीविषयक प्रश्न आहेत?</h2><p>पिकांची काळजी किंवा कापसाचा बाजारभाव याबद्दल सल्लागाराला विचारा.</p></div><button type="button" onClick={onAdvisor}>सल्लागाराला विचारा <Icon name="arrow_forward" /></button></section>
    </div>
    <nav className="summary-bottom-nav" aria-label="मुख्य नेव्हिगेशन"><div className="summary-nav-status"><Icon name="verified" /> शेतकरी हित डिजिटल कृषी सेवा</div><div className="summary-nav-items"><button className="active" aria-current="page"><Icon name="potted_plant" /><small>पिके</small></button><button type="button" onClick={onMarket}><Icon name="monitoring" /><small>बाजार भाव</small></button><button type="button" onClick={onAdvisor}><Icon name="support_agent" /><small>सल्लागार</small></button><button type="button" onClick={onAccount}><Icon name="badge" /><small>माझे खाते</small></button></div></nav>
  </section>;
}
