import { useState, type FormEvent, type ReactNode } from 'react';
import type { SummaryData } from './ReferenceScreens';
import { api } from './services/api';
import './summary.css';
import './summary-edit.css';

type Props = {
  me: SummaryData | null;
  onCrops: () => void;
  onMarket: () => void;
  onAdvisor: () => void;
  onEditProfile: () => void;
  onEditFarm: () => void;
  onRefresh: () => Promise<SummaryData>;
  onLogout: () => void;
};
const soil: Record<string, string> = { 'Medium Black': 'काळी जमीन', 'Deep Black': 'खोल काळी जमीन', Red: 'लाल जमीन', 'Sandy Loam': 'वालुकामय जमीन' };
const water: Record<string, string> = { Well: 'विहीर', Borewell: 'बोअरवेल', Canal: 'कालवा', Rainfed: 'पावसावर आधारित' };
const irrigation: Record<string, string> = { Drip: 'ठिबक सिंचन', Sprinkler: 'तुषार सिंचन', Flood: 'पाट पाणी', Rainfed: 'कोरडवाहू' };
const value = (text?: string | null, labels?: Record<string, string>) => text ? labels?.[text] || text : 'नोंदवलेले नाही';
const amount = (number: number) => '₹' + number.toLocaleString('mr-IN');
const acres = (number: number) => number.toLocaleString('mr-IN', { maximumFractionDigits: 1 }) + ' एकर';
const expenseLabels: Record<string, string> = { seed: 'बियाणे', fertilizer: 'खते व औषधे', labour: 'मजुरी व आंतरमशागत', other: 'इतर खर्च' };
type Expense = NonNullable<SummaryData['expenses']>[number];
type ExpenseForm = { category: string; amount: string; date: string; description: string; plotId: string };

function Icon({ name }: { name: string }) { return <span className="material-symbols-outlined" aria-hidden="true">{name}</span>; }
function Tile({ icon, label, primary, secondary }: { icon: string; label: string; primary: string; secondary?: string }) {
  return <div className="summary-tile"><div className="summary-tile-label"><Icon name={icon} /><span>{label}</span></div><strong>{primary}</strong>{secondary && <small>{secondary}</small>}</div>;
}
function Card({ icon, title, badge, action, children }: { icon: string; title: string; badge?: string; action?: ReactNode; children: ReactNode }) {
  return <section className="summary-card"><div className="summary-card-head"><div><Icon name={icon} /><h3>{title}</h3></div><div className="summary-card-head-actions">{badge && <span className="summary-card-badge">{badge}</span>}{action}</div></div><div className="summary-card-body">{children}</div></section>;
}

export function SummaryScreen({ me, onCrops, onMarket, onAdvisor, onEditProfile, onEditFarm, onRefresh, onLogout }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [expensesOpen, setExpensesOpen] = useState(false);
  const [expenseFormOpen, setExpenseFormOpen] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [expenseForm, setExpenseForm] = useState<ExpenseForm>({ category: 'seed', amount: '', date: new Date().toLocaleDateString('en-CA'), description: '', plotId: '' });
  const [expenseBusy, setExpenseBusy] = useState(false);
  const [expenseError, setExpenseError] = useState('');
  const profile = me?.profile;
  const farm = me?.farm;
  const plot = me?.plots[0];
  const name = profile?.full_name || [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || 'शेतकरी';
  const farmArea = Number(farm?.total_area_acres || 0);
  const mainCrop = value(plot?.crop_name);
  const waterText = [value(farm?.irrigation_type, irrigation), value(farm?.primary_water_source, water)].filter(item => item !== 'नोंदवलेले नाही').join(' + ') || 'नोंदवलेले नाही';
  const cottonPlots = (me?.plots || []).filter(item => /cotton|kapas|kapashi|काप/i.test(item.crop_name || '') && item.id);
  const expenses = [...(me?.expenses || [])].sort((a, b) => b.date.localeCompare(a.date));
  const totalExpense = expenses.reduce((sum, item) => sum + Number(item.amount), 0);
  const categoryTotal = (category: string) => expenses.reduce((sum, item) => sum + ((item.category === category || (category === 'other' && !expenseLabels[item.category])) ? Number(item.amount) : 0), 0);
  function openExpenseForm(expense?: Expense) {
    setEditingExpenseId(expense?.id || null);
    setExpenseForm({ category: expense?.category || 'seed', amount: expense ? String(expense.amount) : '', date: expense?.date || new Date().toLocaleDateString('en-CA'), description: expense?.description || '', plotId: expense?.plot_id || cottonPlots[0]?.id || '' });
    setExpenseError('');
    setExpenseFormOpen(true);
  }
  async function saveExpense(event: FormEvent) {
    event.preventDefault();
    setExpenseBusy(true);
    setExpenseError('');
    try {
      const payload = { category: expenseForm.category, amount: Number(expenseForm.amount), date: expenseForm.date, description: expenseForm.description, plotId: expenseForm.plotId };
      if (editingExpenseId) await api('/expenses/' + encodeURIComponent(editingExpenseId), 'PUT', payload);
      else await api('/expenses', 'POST', payload);
      await onRefresh();
      setExpenseFormOpen(false);
      setExpensesOpen(true);
    } catch (error) { setExpenseError(error instanceof Error ? error.message : 'खर्च जतन झाला नाही.'); }
    finally { setExpenseBusy(false); }
  }
  return <section className="summary-page">
    <header className="summary-app-header">
      <div className="summary-brand"><span className="summary-brand-icon"><Icon name="agriculture" /></span><div><strong>शेतकरी हित</strong><small>महाराष्ट्र डिजिटल कृषी सेवा</small></div></div>
      <div className="summary-header-actions">
        <button type="button" className="summary-icon-button" aria-label="सूचना पहा" aria-expanded={noticeOpen} onClick={() => { setNoticeOpen(!noticeOpen); setMenuOpen(false); }}><Icon name="notifications" /></button>
        <button type="button" className="summary-profile-button" aria-label="प्रोफाईल पर्याय" aria-expanded={menuOpen} onClick={() => { setMenuOpen(!menuOpen); setNoticeOpen(false); }}>{name.slice(0, 1)}</button>
      </div>
      {noticeOpen && <div className="summary-header-popover" role="status">नवीन सूचना नाहीत.</div>}
      {menuOpen && <div className="summary-header-popover summary-account-menu"><button onClick={() => { setMenuOpen(false); onEditProfile(); }}><Icon name="edit" /> प्रोफाईल बदला</button><button onClick={() => { setMenuOpen(false); onLogout(); }}><Icon name="logout" /> बाहेर पडा</button></div>}
    </header>

    <div className="summary-content">
      <Card icon="badge" title="शेतकरी माहिती" badge="✓ सत्यापित">
        <div className="summary-person"><span className="summary-person-avatar">{name.slice(0, 1)}</span><div><h2>{name}</h2><p>{me?.user.mobile || 'मोबाईल नोंदवलेला नाही'}</p></div><button type="button" onClick={onEditProfile} aria-label="माहिती बदला"><Icon name="edit" /></button></div>
        <div className="summary-tile-grid">
          <Tile icon="location_on" label="पत्ता" primary={[profile?.village, profile?.taluka].filter(Boolean).join(', ') || 'नोंदवलेले नाही'} secondary={[profile?.district, 'महाराष्ट्र'].filter(Boolean).join(' • ')} />
          <Tile icon="eco" label="मुख्य पीक व जमीन" primary={mainCrop} secondary={acres(farmArea)} />
          <Tile icon="storefront" label="बाजार समिती" primary="जोडलेली नाही" secondary="बाजारभाव जोडलेले नाहीत" />
          <Tile icon="psychology" label="अनुभव व भाषा" primary="अनुभव नोंदवलेला नाही" secondary={profile?.preferred_language === 'en' ? 'English' : 'मराठी'} />
        </div>
      </Card>

      <Card icon="landscape" title="शेताचा तपशील" badge={farm?.farm_name || 'मुख्य शेत'} action={<button type="button" className="summary-card-edit" onClick={onEditFarm} aria-label="शेताचा तपशील बदला"><Icon name="edit" /></button>}>
        <div className="summary-tile-grid">
          <Tile icon="pin_drop" label="गट व शिवार ठिकाण" primary={value(farm?.farm_name)} secondary={profile?.village ? profile.village + ' शिवार' : 'गट क्रमांक नोंदवलेला नाही'} />
          <Tile icon="terrain" label="जमीन प्रकार" primary={value(farm?.soil_type || plot?.soil_type, soil)} />
          <Tile icon="water_drop" label="सिंचन सुविधा" primary={waterText} />
          <Tile icon="psychiatry" label="चालू वाण" primary={plot ? plot.crop_name + (plot.variety ? ' (' + plot.variety + ')' : '') : 'नोंदवलेले नाही'} secondary={plot ? acres(Number(plot.area_acres)) + (plot.actual_sowing_date ? ' • पेरणी: ' + plot.actual_sowing_date : '') : undefined} />
        </div>
        {me?.plots && me.plots.length > 1 && <p className="summary-more-plots">एकूण {me.plots.length.toLocaleString('mr-IN')} प्लॉट नोंदवलेले आहेत.</p>}
        <button type="button" className="summary-edit-farm" onClick={onEditFarm}><Icon name="edit" /> शेताचा तपशील बदला</button>
      </Card>

      <Card icon="receipt_long" title="कपाशी खर्च नोंद वही" badge={'एकूण खर्च: ' + amount(totalExpense)} action={<button type="button" className="summary-card-edit" onClick={() => openExpenseForm()} aria-label="कपाशी खर्च जोडा" disabled={!cottonPlots.length}><Icon name="edit" /></button>}>
        <div className="summary-expense-grid">
          {Object.entries(expenseLabels).map(([category, label]) => <div key={category}><small>{label}</small><strong>{amount(categoryTotal(category))}</strong></div>)}
        </div>
        <button type="button" className="summary-add-expense" onClick={() => openExpenseForm()} disabled={!cottonPlots.length}><Icon name="add_circle" /> खर्च नोंदवा</button>
        {expenses[0] ? <div className="summary-expense-recent"><span><Icon name="receipt" /></span><div><strong>{expenseLabels[expenses[0].category] || 'इतर खर्च'} · {amount(Number(expenses[0].amount))}</strong><small>{expenses[0].plot_name} · {expenses[0].date}</small></div></div> : <div className="summary-expense-recent"><span><Icon name="science" /></span><div><strong>खर्चाची नोंद उपलब्ध नाही</strong><small>{cottonPlots.length ? 'नवीन नोंद करण्यासाठी खर्च नोंदवा दाबा' : 'कापूस पीक नोंदवल्यावर खर्च जोडता येईल'}</small></div></div>}
        {expenseFormOpen && <form className="summary-expense-form" onSubmit={event => void saveExpense(event)}>
          <h4>{editingExpenseId ? 'खर्चाची नोंद बदला' : 'नवीन कपाशी खर्च जोडा'}</h4>
          <label>खर्चाचा प्रकार<select value={expenseForm.category} onChange={event => setExpenseForm({ ...expenseForm, category: event.target.value })}>{Object.entries(expenseLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>रक्कम (₹)<input type="number" min="0.01" max="10000000" step="0.01" value={expenseForm.amount} onChange={event => setExpenseForm({ ...expenseForm, amount: event.target.value })} required /></label>
          <label>तारीख<input type="date" value={expenseForm.date} onChange={event => setExpenseForm({ ...expenseForm, date: event.target.value })} required /></label>
          {!editingExpenseId && <label>कापूस प्लॉट<select value={expenseForm.plotId} onChange={event => setExpenseForm({ ...expenseForm, plotId: event.target.value })} required>{cottonPlots.map(item => <option key={item.id} value={item.id}>{item.plot_name}</option>)}</select></label>}
          <label>तपशील (ऐच्छिक)<input value={expenseForm.description} onChange={event => setExpenseForm({ ...expenseForm, description: event.target.value })} maxLength={200} placeholder="उदा. बियाणे खरेदी" /></label>
          {expenseError && <p className="ob-error" role="alert">{expenseError}</p>}
          <div className="summary-expense-form-actions"><button type="button" onClick={() => setExpenseFormOpen(false)} disabled={expenseBusy}>रद्द करा</button><button type="submit" disabled={expenseBusy}>{expenseBusy ? 'जतन करत आहे…' : 'खर्च जतन करा'}</button></div>
        </form>}
        <button type="button" className="summary-history-button" onClick={() => setExpensesOpen(!expensesOpen)} aria-expanded={expensesOpen}><Icon name="history" /> मागील खर्च हिशोब पहा</button>
        {expensesOpen && (expenses.length ? <div className="summary-expense-history">{expenses.map(item => <div key={item.id}><span><strong>{expenseLabels[item.category] || 'इतर खर्च'} · {amount(Number(item.amount))}</strong><small>{item.plot_name} · {item.date}{item.description ? ' · ' + item.description : ''}</small></span><button type="button" onClick={() => openExpenseForm(item)} aria-label="खर्चाची नोंद बदला"><Icon name="edit" /></button></div>)}</div> : <p className="summary-history-empty">अजून खर्चाच्या नोंदी उपलब्ध नाहीत.</p>)}
      </Card>
    </div>

    <nav className="summary-bottom-nav" aria-label="मुख्य नेव्हिगेशन"><div className="summary-nav-status"><Icon name="verified" /> शेतकरी हित डिजिटल कृषी सेवा</div><div className="summary-nav-items"><button onClick={onCrops}><Icon name="potted_plant" /><small>पिके</small></button><button onClick={onMarket}><Icon name="monitoring" /><small>बाजार भाव</small></button><button onClick={onAdvisor}><Icon name="support_agent" /><small>सल्लागार</small></button><button className="active" aria-current="page"><Icon name="badge" /><small>माझे खाते</small></button></div></nav>
  </section>;
}
