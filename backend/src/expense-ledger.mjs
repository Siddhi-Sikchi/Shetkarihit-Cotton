export const isCottonCrop = name => typeof name === 'string' && /cotton|kapas|kapashi|काप/i.test(name);

export function parseExpense(data) {
  const category = data?.category;
  const amount = Number(data?.amount);
  const date = data?.date;
  const description = typeof data?.description === 'string' ? data.description.trim() : '';
  if (!['seed', 'fertilizer', 'labour', 'other'].includes(category)) throw Object.assign(new Error('Select an expense category'), { status: 400 });
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000 || Math.abs(Math.round(amount * 100) - amount * 100) > 0.000001) throw Object.assign(new Error('Enter a valid amount up to two decimal places'), { status: 400 });
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw Object.assign(new Error('Enter a valid expense date'), { status: 400 });
  if (description.length > 200) throw Object.assign(new Error('Description is too long'), { status: 400 });
  return { category, amount, date, description: description || null };
}
