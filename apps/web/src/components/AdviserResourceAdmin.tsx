import { useCallback, useEffect, useState } from 'react';
import { api, type ManagedSlot, type SupportItemInput } from '../lib/api';
import { STRINGS } from '../strings/en';
import type { AdviserAvailabilityOverview, SupportItem } from '../types';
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

function toLocalInput(value: string) {
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

interface AdviserResourceAdminProps {
  onSlotChanged?: () => void;
}

export function AdviserResourceAdmin({ onSlotChanged }: AdviserResourceAdminProps) {
  const [slots, setSlots] = useState<ManagedSlot[]>([]);
  const [overview, setOverview] = useState<AdviserAvailabilityOverview | null>(null);
  const [selectedStudentBySlot, setSelectedStudentBySlot] = useState<Record<string, string>>({});
  const [items, setItems] = useState<SupportItem[]>([]);
  const [slotForm, setSlotForm] = useState(emptySlot);
  const [editingSlot, setEditingSlot] = useState<string | null>(null);
  const [supportForm, setSupportForm] = useState<SupportItemInput>(emptySupport);
  const [editingSupport, setEditingSupport] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [slotResult, supportResult, availabilityOverview] = await Promise.all([
        api.adviserSlots(),
        api.getSupportItems(),
        api.adviserAvailabilityOverview(),
      ]);
      setSlots(slotResult.slots);
      setItems(supportResult.items);
      setOverview(availabilityOverview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load adviser resources.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const offerSlotToStudent = async (slotId: string, studentRef: string) => {
    if (!studentRef) return;
    setError('');
    setNotice('');
    try {
      const res = await api.adviserOfferSlot(slotId, { student_ref: studentRef });
      setNotice(`Slot offered to ${res.student_ref} for confirmation.`);
      await refresh();
      onSlotChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to offer slot to student.');
    }
  };

  const saveSlot = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const payload = {
      ...slotForm,
      starts_at: new Date(slotForm.starts_at).toISOString(),
      ends_at: new Date(slotForm.ends_at).toISOString(),
    };
    try {
      if (editingSlot) await api.adviserUpdateSlot(editingSlot, payload);
      else await api.adviserCreateSlot(payload);
      setEditingSlot(null);
      setSlotForm(emptySlot);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save schedule slot.');
    }
  };

  const saveSupport = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      if (editingSupport) await api.adviserUpdateSupportItem(editingSupport, supportForm);
      else await api.adviserCreateSupportItem(supportForm);
      setEditingSupport(null);
      setSupportForm(emptySupport);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save support entry.');
    }
  };

  const beginSlotEdit = (slot: ManagedSlot) => {
    setEditingSlot(slot.id);
    setSlotForm({
      counsellor_label: slot.counsellor_label,
      starts_at: toLocalInput(slot.starts_at),
      ends_at: toLocalInput(slot.ends_at),
      day_of_week: slot.day_of_week,
      block_code: slot.block_code,
    });
  };

  const beginSupportEdit = (item: SupportItem) => {
    setEditingSupport(item.id);
    setSupportForm({
      category: item.category as SupportItemInput['category'],
      title: item.title,
      description: item.description,
      contact_label: item.contact_label,
      contact_value: item.contact_value,
      is_urgent: item.is_urgent,
    });
  };

  const inputClass = 'mt-1 min-h-10 w-full rounded-md border border-[#d7dfdb] px-3 text-sm';
  const buttonClass = 'min-h-9 rounded-md border border-[#d7dfdb] px-3 text-xs font-semibold hover:bg-[#f3f5f4]';

  return (
    <section aria-labelledby="resource-admin-heading" className="space-y-5">
      <div>
        <h2 id="resource-admin-heading" className="text-xl font-bold text-[#132620]">Schedules & support directory</h2>
        <p className="mt-1 text-sm text-[#52655e]">Manage records stored in the configured Supabase project. Booked or held slots cannot be edited or deleted.</p>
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
                <span className="text-xs text-[#52655e]">{overview.students.length} students</span>
              </div>
              {overview.overlaps.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {overview.overlaps.map((ov) => (
                    <button
                      key={`${ov.day_of_week}-${ov.block_code}`}
                      type="button"
                      onClick={() => {
                        setEditingSlot(null);
                        setSlotForm((prev) => ({
                          ...prev,
                          day_of_week: ov.day_of_week,
                          block_code: ov.block_code,
                        }));
                      }}
                      title={`Click to pre-fill slot form for ${ov.student_refs.join(', ')}`}
                      className="rounded-md border border-[#cfe4dc] bg-[#f3f8f6] px-2.5 py-1 text-xs font-medium text-[#164b3e] hover:bg-[#e4f0eb]"
                    >
                      {STRINGS.availability.dayNames[ov.day_of_week - 1]?.slice(0, 3)}{' '}
                      {STRINGS.availability.blockNames[ov.block_code]} · {ov.count} ({ov.student_refs.join(', ')})
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#52655e]">No overlapping student availability preferences recorded yet.</p>
              )}
              {overview.students.length > 0 && (
                <ul className="divide-y divide-[#e1e6e3] text-xs">
                  {overview.students.map((st) => (
                    <li key={st.student_ref} className="py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#132620]">
                          {st.display_name} ({st.student_ref})
                        </span>
                        <span className="text-[#52655e]">{st.waitlist_status}</span>
                      </div>
                      <p className="mt-1 text-[#52655e]">
                        {st.blocks.length > 0
                          ? st.blocks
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
                <span className="text-xs text-[#52655e]">{overview.offers.length} recent</span>
              </div>
              {overview.offers.length === 0 ? (
                <p className="text-xs text-[#52655e]">No slot offers sent yet.</p>
              ) : (
                <ul className="divide-y divide-[#e1e6e3] text-xs">
                  {overview.offers.slice(0, 8).map((offer) => (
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
            <h3 className="font-semibold text-[#132620]">{editingSlot ? 'Edit open slot' : 'Create schedule slot'}</h3>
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
                <button className={`${buttonClass} bg-[#1a6354] text-white`} type="submit">{editingSlot ? 'Save slot' : 'Create slot'}</button>
                {editingSlot && <button className={buttonClass} type="button" onClick={() => { setEditingSlot(null); setSlotForm(emptySlot); }}>Cancel</button>}
              </div>
            </form>
            <ul className="divide-y divide-[#e1e6e3]">
              {(overview?.slots ?? slots.map((s) => ({ ...s, held_by_student_ref: null, booked_by_student_ref: null, matching_student_refs: [] }))).map((slot) => {
                const waitingStudents = (overview?.students ?? []).filter((st) => st.waitlist_status === 'waiting');
                const defaultRef = slot.matching_student_refs[0] ?? waitingStudents[0]?.student_ref ?? '';
                const chosenRef = selectedStudentBySlot[slot.id] ?? defaultRef;
                return (
                  <li key={slot.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>{slot.counsellor_label}</strong>
                        <span className="block text-xs text-[#52655e]">
                          {formatIstDateTime(slot.starts_at)} · {slot.status}
                          {slot.held_by_student_ref ? ` · Held for ${slot.held_by_student_ref}` : ''}
                          {slot.booked_by_student_ref ? ` · Booked by ${slot.booked_by_student_ref}` : ''}
                          {slot.matching_student_refs.length > 0 && slot.status === 'open'
                            ? ` · Matches ${slot.matching_student_refs.join(', ')}`
                            : ''}
                        </span>
                      </span>
                      {(slot.status === 'open' || slot.status === 'released') && (
                        <span className="flex gap-2">
                          <button className={buttonClass} onClick={() => beginSlotEdit(slot)}>Edit</button>
                          <button className={buttonClass} onClick={() => void api.adviserDeleteSlot(slot.id).then(refresh).catch((err) => setError((err as Error).message))}>Delete</button>
                        </span>
                      )}
                    </div>
                    {(slot.status === 'open' || slot.status === 'released') && waitingStudents.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Select student for ${slot.counsellor_label}`}
                          value={chosenRef}
                          onChange={(e) =>
                            setSelectedStudentBySlot((prev) => ({ ...prev, [slot.id]: e.target.value }))
                          }
                          className="min-h-8 rounded-md border border-[#d7dfdb] bg-white px-2 text-xs"
                        >
                          {waitingStudents.map((st) => (
                            <option key={st.student_ref} value={st.student_ref}>
                              {st.display_name} ({st.student_ref})
                              {slot.matching_student_refs.includes(st.student_ref) ? ' · matches' : ''}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void offerSlotToStudent(slot.id, chosenRef)}
                          className={`${buttonClass} bg-[#1a6354] text-white hover:bg-[#144f43]`}
                        >
                          Offer to student
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
              {slots.length === 0 && <li className="py-3 text-sm text-[#52655e]">No schedule records are configured.</li>}
            </ul>
          </div>
          <div className="space-y-4 rounded-xl border border-[#e1e6e3] bg-white p-4">
            <h3 className="font-semibold text-[#132620]">{editingSupport ? 'Edit directory entry' : 'Create support directory entry'}</h3>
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
                <button className={`${buttonClass} bg-[#1a6354] text-white`} type="submit">{editingSupport ? 'Save entry' : 'Create entry'}</button>
                {editingSupport && <button className={buttonClass} type="button" onClick={() => { setEditingSupport(null); setSupportForm(emptySupport); }}>Cancel</button>}
              </div>
            </form>
            <ul className="divide-y divide-[#e1e6e3]">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <span><strong>{item.title}</strong><span className="block text-xs text-[#52655e]">{item.category} · {item.contact_value}</span></span>
                  <span className="flex gap-2"><button className={buttonClass} onClick={() => beginSupportEdit(item)}>Edit</button><button className={buttonClass} onClick={() => void api.adviserDeleteSupportItem(item.id).then(refresh).catch((err) => setError((err as Error).message))}>Delete</button></span>
                </li>
              ))}
              {items.length === 0 && <li className="py-3 text-sm text-[#52655e]">No support directory records are configured.</li>}
            </ul>
          </div>
        </div>
        </div>
      )}
    </section>
  );
}
