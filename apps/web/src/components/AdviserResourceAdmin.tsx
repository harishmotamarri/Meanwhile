import { useCallback, useEffect, useState } from 'react';
import { api, type ManagedSlot, type SupportItemInput } from '../lib/api';
import { STRINGS } from '../strings/en';
import type { AdviserAvailabilityOverview } from '../types';
import { formatIstDateTime } from '../lib/time';

const categories: SupportItemInput['category'][] = [
  'urgent', 'wellbeing', 'academic', 'finance', 'accommodation', 'peer', 'other',
];

const emptySupport: SupportItemInput = {
  category: 'wellbeing',
  title: '',
  description: '',
  contact_label: '',
  contact_value: '',
  is_urgent: false,
};

const emptySlot = {
  counsellor_label: '',
  starts_at: '',
  ends_at: '',
  day_of_week: 1,
  block_code: 'morning' as ManagedSlot['block_code'],
};

interface AdviserResourceAdminProps {
  onSlotChanged?: () => void;
}

export function AdviserResourceAdmin({ onSlotChanged }: AdviserResourceAdminProps) {
  const [overview, setOverview] = useState<AdviserAvailabilityOverview | null>(null);
  const [slotForm, setSlotForm] = useState(emptySlot);
  const [supportForm, setSupportForm] = useState<SupportItemInput>(emptySupport);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setError('');
    try {
      const overviewRes = await api.adviserAvailabilityOverview();
      setOverview(overviewRes ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load adviser resources.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const saveSlot = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    const payload = {
      ...slotForm,
      starts_at: new Date(slotForm.starts_at).toISOString(),
      ends_at: new Date(slotForm.ends_at).toISOString(),
    };
    try {
      await api.adviserCreateSlot(payload);
      setSlotForm(emptySlot);
      setNotice('Schedule slot created.');
      await refresh();
      onSlotChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save schedule slot.');
    }
  };

  const saveSupport = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      await api.adviserCreateSupportItem(supportForm);
      setSupportForm(emptySupport);
      setNotice('Support directory entry created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save support entry.');
    }
  };

  const inputClass = 'mt-1 min-h-10 w-full rounded-md border border-[#d7dfdb] px-3 text-sm';
  const buttonClass = 'min-h-9 rounded-md border border-[#d7dfdb] px-3 text-xs font-semibold hover:bg-[#f3f5f4]';

  return (
    <section aria-labelledby="resource-admin-heading" className="space-y-5">
      <div>
        <h2 id="resource-admin-heading" className="text-xl font-bold text-[#132620]">Schedules & support directory</h2>
      </div>
      {notice && <p role="status" className="rounded-lg border border-[#d8e5df] bg-[#f3f8f6] p-3 text-sm text-[#164b3e]">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-[#fef2f2] p-3 text-sm text-[#991b1b]">{error}</p>}
      {loading ? <p className="text-sm text-[#52655e]">Loading live records…</p> : (
        <div className="space-y-5">
        {overview && (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-[#e1e6e3] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-[#132620]">Student availability & overlaps ({overview.timezone})</h3>
                <span className="text-xs text-[#52655e]">{(overview.students ?? []).length} students</span>
              </div>
              {(overview.overlaps ?? []).length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {(overview.overlaps ?? []).map((ov) => (
                    <button
                      key={`${ov.day_of_week}-${ov.block_code}`}
                      type="button"
                      onClick={() => {
                        setSlotForm((prev) => ({
                          ...prev,
                          day_of_week: ov.day_of_week,
                          block_code: ov.block_code,
                        }));
                      }}
                      title={`Click to pre-fill slot form for ${(ov.student_refs ?? []).join(', ')}`}
                      className="rounded-md border border-[#cfe4dc] bg-[#f3f8f6] px-2.5 py-1 text-xs font-medium text-[#164b3e] hover:bg-[#e4f0eb]"
                    >
                      {STRINGS.availability.dayNames[ov.day_of_week - 1]?.slice(0, 3)}{' '}
                      {STRINGS.availability.blockNames[ov.block_code]} · {ov.count} ({(ov.student_refs ?? []).join(', ')})
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#52655e]">No overlapping availability yet.</p>
              )}
              {(overview.students ?? []).length > 0 && (
                <ul className="max-h-[330px] divide-y divide-[#e1e6e3] overflow-y-auto text-xs">
                  {(overview.students ?? []).map((st) => (
                    <li key={st.student_ref} className="py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#132620]">
                          {st.display_name} ({st.student_ref})
                        </span>
                        <span className="text-[#52655e]">{st.waitlist_status}</span>
                      </div>
                      <p className="mt-1 text-[#52655e]">
                        {(st.blocks ?? []).length > 0
                          ? (st.blocks ?? [])
                              .map(
                                (b) =>
                                  `${STRINGS.availability.dayNames[b.day_of_week - 1]?.slice(0, 3)} ${STRINGS.availability.blockNames[b.block_code]}`,
                              )
                              .join(', ')
                          : 'No preferred blocks selected'}
                      </p>
                      {st.scheduling_note && (
                        <p className="mt-0.5 text-[11px] text-[#132620]">Note: {st.scheduling_note}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-3 rounded-xl border border-[#e1e6e3] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-[#132620]">Slot offers & confirmations</h3>
                <span className="text-xs text-[#52655e]">{(overview.offers ?? []).length} recent</span>
              </div>
              {(overview.offers ?? []).length === 0 ? (
                <p className="text-xs text-[#52655e]">No slot offers sent yet.</p>
              ) : (
                <ul className="max-h-[300px] divide-y divide-[#e1e6e3] overflow-y-auto text-xs">
                  {(overview.offers ?? []).map((offer) => (
                    <li key={offer.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="font-semibold text-[#132620]">
                          {offer.display_name || offer.student_ref} · {offer.counsellor_label}
                        </p>
                        <p className="font-mono-num text-[11px] text-[#52655e]">
                          {offer.starts_at ? formatIstDateTime(offer.starts_at) : '—'}
                          {' · '}
                          Expires {formatIstDateTime(offer.expires_at)}
                        </p>
                      </div>
                      <span className="rounded-md border border-[#e1e6e3] bg-[#fafbfa] px-2 py-0.5 font-semibold text-[#132620]">
                        {offer.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-[#e1e6e3] bg-white p-4">
            <h3 className="font-semibold text-[#132620]">Create schedule slot</h3>
            <form onSubmit={(event) => void saveSlot(event)} className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium">Adviser / counsellor label
                <input required maxLength={120} className={inputClass} value={slotForm.counsellor_label} onChange={(e) => setSlotForm({ ...slotForm, counsellor_label: e.target.value })} />
              </label>
              <label className="text-xs font-medium">Weekday
                <select className={inputClass} value={slotForm.day_of_week} onChange={(e) => setSlotForm({ ...slotForm, day_of_week: Number(e.target.value) })}>
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((day, index) => <option key={day} value={index + 1}>{day}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium">Start
                <input required type="datetime-local" className={inputClass} value={slotForm.starts_at} onChange={(e) => setSlotForm({ ...slotForm, starts_at: e.target.value })} />
              </label>
              <label className="text-xs font-medium">End
                <input required type="datetime-local" className={inputClass} value={slotForm.ends_at} onChange={(e) => setSlotForm({ ...slotForm, ends_at: e.target.value })} />
              </label>
              <label className="text-xs font-medium">Availability block
                <select className={inputClass} value={slotForm.block_code} onChange={(e) => setSlotForm({ ...slotForm, block_code: e.target.value as ManagedSlot['block_code'] })}>
                  <option value="morning">Morning</option><option value="midday">Midday</option><option value="afternoon">Afternoon</option>
                </select>
              </label>
              <div className="flex items-end gap-2">
                <button className={`${buttonClass} bg-[#1a6354] text-white`} type="submit">Create slot</button>
              </div>
            </form>
          </div>
          <div className="space-y-4 rounded-xl border border-[#e1e6e3] bg-white p-4">
            <h3 className="font-semibold text-[#132620]">Create support directory entry</h3>
            <form onSubmit={(event) => void saveSupport(event)} className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium">Category
                <select className={inputClass} value={supportForm.category} onChange={(e) => setSupportForm({ ...supportForm, category: e.target.value as SupportItemInput['category'] })}>{categories.map((category) => <option key={category}>{category}</option>)}</select>
              </label>
              <label className="text-xs font-medium">Title<input required maxLength={240} className={inputClass} value={supportForm.title} onChange={(e) => setSupportForm({ ...supportForm, title: e.target.value })} /></label>
              <label className="text-xs font-medium">Contact label<input required maxLength={240} className={inputClass} value={supportForm.contact_label} onChange={(e) => setSupportForm({ ...supportForm, contact_label: e.target.value })} /></label>
              <label className="text-xs font-medium">Contact value<input required maxLength={240} className={inputClass} value={supportForm.contact_value} onChange={(e) => setSupportForm({ ...supportForm, contact_value: e.target.value })} /></label>
              <label className="text-xs font-medium sm:col-span-2">Description<textarea required maxLength={1000} className={`${inputClass} min-h-20 py-2`} value={supportForm.description} onChange={(e) => setSupportForm({ ...supportForm, description: e.target.value })} /></label>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={supportForm.is_urgent} onChange={(e) => setSupportForm({ ...supportForm, is_urgent: e.target.checked })} />Urgent resource</label>
              <div className="flex items-center gap-2">
                <button className={`${buttonClass} bg-[#1a6354] text-white`} type="submit">Create entry</button>
              </div>
            </form>
          </div>
        </div>
        </div>
      )}
    </section>
  );
}
