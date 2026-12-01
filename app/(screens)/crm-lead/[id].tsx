import React, { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarPlus, Circle, Ellipsis, FileText, MessageSquarePlus, Pencil, Trash2, UserPlus } from 'lucide-react-native';
import { crm, dueAt, DUE_TIMES, formatDue, LOST_REASONS, TASK_TYPES } from '../../../src/lib/apis/crm';
import { ops } from '../../../src/lib/apis/ops';
import { useApi } from '../../../src/lib/query';
import { useAuth } from '../../../src/context/AuthContext';
import { useCanOpen } from '../../../src/lib/access';
import { formatDate, formatINR, formatPhone, timeAgo } from '../../../src/lib/formatters';
import { INTERACTIONS } from '../../../src/lib/constants';
import {
  Avatar, Badge, Button, Card, Chips, DateField, ErrorState, FormSection, GUTTER, IconButton, InfoRow, ListSkeleton, Screen, Section, SelectField, Sheet, space, T, Tap, TextField,
  haptic, num, radius, useOverlay, useTheme,
} from '../../../src/ds';
import { ContactBar } from '../../../src/components/kit';
import { Timeline } from '../../../src/components/timeline';
import { DoneSheet } from '../crm';
import type { CrmStage, CrmTask, CrmTaskType, InteractionType } from '../../../src/types';

const today = () => new Date().toISOString().slice(0, 10);
const tomorrow = () => new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

/** One lead in CRM Pro: stage, deal, next steps and history. */
export default function CrmLead() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const p = useTheme();
  const { hasPermission: can } = useAuth();
  const canOpen = useCanOpen();
  const { actions, toast } = useOverlay();
  const q = useApi(['crm', 'lead', id], () => crm.lead(id!), { enabled: !!id });
  const overview = useApi(['crm', 'overview'], crm.overview, { staleTime: 60_000 });
  const [sheet, setSheet] = useState<'log' | 'task' | 'deal' | null>(null);
  const [doneFor, setDoneFor] = useState<CrmTask | null>(null);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  const x = d?.lead;
  const manage = !!overview.data?.can.manage;
  const stage = d?.pipeline.stages.find((s) => s.id === x?.stageId);
  const openTasks = (d?.tasks || []).filter((t) => t.status === 'Open');
  const refresh = () => void q.refresh();

  const move = async (s: CrmStage, lostReason?: string) => {
    if (!x || s.id === x.stageId) return;
    if (s.kind === 'lost' && !lostReason) {
      return actions({ title: `Why was ${x.prospectName} lost?`, items: LOST_REASONS.map((r) => ({ label: r, onPress: () => void move(s, r) })) });
    }
    try { await crm.move(x.id, s.id, { lostReason }); haptic.success(); toast(`Moved to ${s.name}`); refresh(); } catch (e: any) { toast(e.message, 'error'); }
  };
  const convert = async () => {
    if (!x || !d) return;
    setBusy(true);
    try {
      const r = await ops.convertLeadCustomer(x);
      const won = d.pipeline.stages.find((s) => s.kind === 'won');
      if (won) await crm.move(x.id, won.id, { customerId: r.customer.id });
      haptic.success();
      toast('Customer created');
      router.replace({ pathname: '/customer/[id]', params: { id: r.customer.id } });
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const del = () => {
    const run = async () => { try { await crm.deleteLead(id!); toast('Lead moved to recycle bin'); router.back(); } catch (e: any) { toast(e.message, 'error'); } };
    if (Platform.OS === 'web') return void run();
    Alert.alert('Delete lead?', 'It moves to the recycle bin for 30 days with its tasks and history.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void run() }]);
  };
  const menu = () => actions({
    title: x?.prospectName,
    items: [
      manage && { label: 'Edit details', icon: <Pencil size={20} color={p.accentText} />, onPress: () => router.push({ pathname: '/lead-form', params: { id } }) },
      manage && { label: 'Deal value, owner, tags', icon: <Pencil size={20} color={p.accentText} />, onPress: () => setSheet('deal') },
      canOpen('quotations') && can('quotations.manage') && { label: 'New quotation', icon: <FileText size={20} color={p.accentText} />, onPress: () => router.push({ pathname: '/quotation-form', params: { leadId: id } }) },
      manage && can('customers.create') && !x?.customerId && stage?.kind !== 'lost' && { label: 'Convert to customer', icon: <UserPlus size={20} color={p.accentText} />, onPress: () => void convert() },
      manage && { label: 'Delete lead', destructive: true, icon: <Trash2 size={20} color={p.red} />, onPress: del },
    ].filter(Boolean) as any,
  });

  return (
    <Screen title={x?.prospectName || 'Lead'} large={false} back refreshing={q.refreshing} onRefresh={q.refresh}
      right={x && manage ? <IconButton icon={<Ellipsis size={18} color={p.label} />} label="More actions" onPress={menu} /> : undefined}
      footer={x && manage ? <>
        <Button title="Log" kind="tinted" icon={<MessageSquarePlus size={18} color={p.accentText} />} onPress={() => setSheet('log')} style={{ flex: 1 }} />
        <Button title="Task" kind="tinted" icon={<CalendarPlus size={18} color={p.accentText} />} onPress={() => setSheet('task')} style={{ flex: 1 }} />
        {can('customers.create') && !x.customerId && stage?.kind !== 'lost' ? <Button title="Convert" loading={busy} onPress={convert} style={{ flex: 1 }} /> : null}
      </> : undefined}>
      {q.error ? <ErrorState message={q.error} onRetry={q.refresh} /> : q.loading || !x || !d ? <ListSkeleton rows={4} avatar={false} /> : (
        <>
          <View style={{ alignItems: 'center', gap: 6, paddingTop: space.s }}>
            <Avatar name={x.prospectName} size={72} />
            <T variant="title2" align="center">{x.prospectName}</T>
            <T variant="subhead" color="secondary" align="center">{[x.customId, x.leadSource, x.sourceDetail].filter(Boolean).join(' · ')}</T>
            {x.dealValue ? <T variant="headline">{formatINR(x.dealValue)}</T> : null}
          </View>
          <ContactBar phone={x.phone} email={x.email} address={[x.address, x.city, x.state].filter(Boolean).join(', ')} whatsappText={`Hello ${x.prospectName},`} />

          <View>
            <T variant="footnote" color="secondary" style={{ paddingHorizontal: space.l, marginBottom: 6, textTransform: 'uppercase' }}>Stage</T>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.s, paddingHorizontal: 2 }}>
              {d.pipeline.stages.map((s) => {
                const on = s.id === x.stageId;
                const color = s.kind === 'won' ? p.green : s.kind === 'lost' ? p.red : p.accent;
                return (
                  <Tap key={s.id} disabled={!manage} onPress={() => void move(s)} scaleTo={0.94} accessibilityRole="button" accessibilityState={{ selected: on }}
                    style={{ paddingHorizontal: 14, height: 34, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: on ? color : p.surface }}>
                    <T variant="subhead" weight={on ? '600' : '400'} style={{ color: on ? '#fff' : p.label }}>{s.name}</T>
                  </Tap>
                );
              })}
            </ScrollView>
            {stage?.kind === 'lost' && x.lostReason ? <T variant="footnote" color="red" style={{ paddingHorizontal: space.l, marginTop: 6 }}>Lost because: {x.lostReason}</T> : null}
          </View>

          {d.existingCustomer && !x.customerId ? <Card><T variant="subhead">{d.existingCustomer.name} ({d.existingCustomer.customId}) is already a customer with this number.</T></Card> : null}
          {d.duplicate ? <Card><T variant="subhead" color="orange">Another lead has the same number: {d.duplicate.name} ({d.duplicate.customId}, {d.duplicate.status}).</T></Card> : null}

          <Card style={{ gap: space.s }}>
            <T variant="headline">Next steps · {openTasks.length}</T>
            {openTasks.length ? openTasks.map((t) => {
              const due = formatDue(t.dueAt);
              return (
                <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: 6 }}>
                  <Tap disabled={!manage} onPress={() => setDoneFor(t)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Mark ${t.title} done`}><Circle size={22} color={p.tertiary} /></Tap>
                  <View style={{ flex: 1 }}>
                    <T variant="body" numberOfLines={2}>{t.title}</T>
                    <T variant="footnote" color={due.overdue ? 'red' : 'secondary'}>{t.type} · {due.overdue ? 'Overdue · ' : ''}{due.text}</T>
                  </View>
                </View>
              );
            }) : <T variant="subhead" color="secondary">{stage?.kind === 'open' ? 'Nothing planned. Add the next call or visit so this lead doesn\'t go cold.' : 'No open tasks.'}</T>}
          </Card>

          <Section header="Deal">
            <InfoRow label="Value" value={x.dealValue ? formatINR(x.dealValue) : undefined} />
            <InfoRow label="Expected to close" value={x.expectedCloseDate ? formatDate(x.expectedCloseDate) : undefined} />
            <InfoRow label="Owner" value={x.ownerName || 'Unassigned'} />
            <InfoRow label="Tags" value={x.tags?.length ? x.tags.join(', ') : undefined} />
            <InfoRow label="Monthly bill" value={x.monthlyElectricityBill ? formatINR(x.monthlyElectricityBill) : undefined} />
            <InfoRow label="Proposed system" value={x.proposedCapacityKw ? `${x.proposedCapacityKw} kW` : undefined} />
          </Section>

          {d.quotations.length ? (
            <Section header="Quotations">
              {d.quotations.map((qt) => <InfoRow key={qt.id} label={`${qt.quotationNumber} · ${qt.status}`} value={formatINR(qt.totalAmount)} />)}
            </Section>
          ) : null}

          <Card style={{ gap: space.m }}>
            <T variant="headline">History</T>
            <Timeline steps={d.timeline.slice(0, 40).map((t, i) => ({ title: `${t.title} · ${timeAgo(t.at)}`, subtitle: [t.detail, t.by].filter(Boolean).join('\n') || undefined, state: i === 0 ? 'current' : 'done' }))} />
          </Card>

          <Section header="Contact">
            <InfoRow label="Phone" value={formatPhone(x.phone)} />
            <InfoRow label="Email" value={x.email} />
            <InfoRow label="Address" value={[x.address, x.city, x.state, x.pincode].filter(Boolean).join(', ')} multiline />
            <InfoRow label="Added" value={formatDate(x.createdAt)} />
            {x.notes ? <InfoRow label="Notes" value={x.notes} multiline /> : null}
          </Section>
        </>
      )}
      {x ? <LogSheet visible={sheet === 'log'} leadId={x.id} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); refresh(); }} /> : null}
      {x ? <TaskSheet visible={sheet === 'task'} leadId={x.id} name={x.prospectName} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); refresh(); }} /> : null}
      {x && overview.data ? <DealSheet visible={sheet === 'deal'} lead={x} staff={overview.data.can.viewAll ? overview.data.staff : []} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); refresh(); }} /> : null}
      <DoneSheet task={doneFor} onClose={() => setDoneFor(null)} onDone={async (outcome) => {
        const t = doneFor!; setDoneFor(null);
        try { await crm.updateTask(t.id, { status: 'Done', outcome }); haptic.success(); toast('Done'); refresh(); } catch (e: any) { toast(e.message, 'error'); }
      }} />
    </Screen>
  );
}

/** Day + time of day, the way people plan calls ("tomorrow evening"). */
function WhenPicker({ day, time, onDay, onTime }: { day: string; time: string; onDay: (v: string) => void; onTime: (v: string) => void }) {
  const quick = day === today() ? 'today' : day === tomorrow() ? 'tomorrow' : 'other';
  return (
    <View style={{ gap: space.s }}>
      <Chips value={quick} onChange={(v) => (v === 'today' ? onDay(today()) : v === 'tomorrow' ? onDay(tomorrow()) : null)} options={[{ value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }, { value: 'other', label: 'Other day' }]} />
      {quick === 'other' ? <FormSection><DateField label="Day" value={day} onChange={onDay} minimumDate={new Date()} /></FormSection> : null}
      <Chips value={time} onChange={onTime} options={DUE_TIMES.map((t) => ({ value: t.value, label: t.label }))} />
    </View>
  );
}

function LogSheet({ visible, leadId, onClose, onSaved }: { visible: boolean; leadId: string; onClose: () => void; onSaved: () => void }) {
  const { toast } = useOverlay();
  const [type, setType] = useState<InteractionType>('Call');
  const [summary, setSummary] = useState('');
  const [plan, setPlan] = useState<'yes' | 'no'>('yes');
  const [nextType, setNextType] = useState<CrmTaskType>('Call');
  const [day, setDay] = useState(tomorrow());
  const [time, setTime] = useState('10:30');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setType('Call'); setSummary(''); setPlan('yes'); setNextType('Call'); setDay(tomorrow()); setTime('10:30'); } }, [visible]);
  const save = async () => {
    if (!summary.trim()) { toast('Write what happened', 'error'); return; }
    setBusy(true);
    try {
      await crm.logActivity(leadId, { type, summary: summary.trim(), ...(plan === 'yes' ? { nextAt: dueAt(day, time), nextType } : {}) });
      haptic.success(); toast(plan === 'yes' ? 'Saved · next step planned' : 'Saved'); onSaved();
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Log what happened" footer={<Button title="Save" loading={busy} onPress={save} style={{ flex: 1 }} />}>
      <View style={{ paddingHorizontal: GUTTER, gap: space.m }}>
        <Chips value={type} onChange={setType} options={INTERACTIONS.map((i) => ({ value: i as InteractionType, label: i }))} />
        <FormSection><TextField label="What happened" value={summary} onChange={setSummary} multiline autoFocus placeholder="e.g. Wants 5 kW with subsidy, site visit Saturday" /></FormSection>
        <Chips value={plan} onChange={setPlan} options={[{ value: 'yes', label: 'Plan next step' }, { value: 'no', label: 'No next step' }]} />
        {plan === 'yes' ? (
          <>
            <Chips value={nextType} onChange={setNextType} options={TASK_TYPES.slice(0, 4).map((t) => ({ value: t, label: t }))} />
            <WhenPicker day={day} time={time} onDay={setDay} onTime={setTime} />
          </>
        ) : null}
      </View>
    </Sheet>
  );
}

function TaskSheet({ visible, leadId, name, onClose, onSaved }: { visible: boolean; leadId: string; name: string; onClose: () => void; onSaved: () => void }) {
  const { toast } = useOverlay();
  const [title, setTitle] = useState('');
  const [type, setType] = useState<CrmTaskType>('Call');
  const [day, setDay] = useState(tomorrow());
  const [time, setTime] = useState('10:30');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setTitle(`Call ${name}`); setType('Call'); setDay(tomorrow()); setTime('10:30'); } }, [visible]);
  const save = async () => {
    if (!title.trim()) { toast('Write the task', 'error'); return; }
    setBusy(true);
    try { await crm.createTask({ leadId, title: title.trim(), type, dueAt: dueAt(day, time) }); haptic.success(); toast('Task added'); onSaved(); }
    catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Add task" footer={<Button title="Add task" loading={busy} onPress={save} style={{ flex: 1 }} />}>
      <View style={{ paddingHorizontal: GUTTER, gap: space.m }}>
        <FormSection><TextField label="Task" value={title} onChange={setTitle} /></FormSection>
        <Chips value={type} onChange={setType} options={TASK_TYPES.map((t) => ({ value: t, label: t }))} />
        <WhenPicker day={day} time={time} onDay={setDay} onTime={setTime} />
      </View>
    </Sheet>
  );
}

function DealSheet({ visible, lead, staff, onClose, onSaved }: { visible: boolean; lead: { id: string; dealValue?: number; expectedCloseDate?: string; assignedToUserId?: string; tags?: string[] }; staff: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useOverlay();
  const [value, setValue] = useState('');
  const [close, setClose] = useState('');
  const [owner, setOwner] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setValue(lead.dealValue ? String(lead.dealValue) : ''); setClose(lead.expectedCloseDate || ''); setOwner(lead.assignedToUserId || ''); setTags((lead.tags || []).join(', ')); } }, [visible]);
  const save = async () => {
    setBusy(true);
    try {
      await crm.updateLead(lead.id, { dealValue: value ? num(value) : null, expectedCloseDate: close || null, tags, ...(staff.length ? { assignedTo: owner || null } : {}) });
      haptic.success(); toast('Saved'); onSaved();
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Deal" footer={<Button title="Save" loading={busy} onPress={save} style={{ flex: 1 }} />}>
      <View style={{ paddingHorizontal: GUTTER, gap: space.m }}>
        <FormSection>
          <TextField label="Deal value (₹)" kind="money" value={value} onChange={setValue} />
          <DateField label="Expected to close" value={close} onChange={setClose} placeholder="Optional" />
          {staff.length ? <SelectField label="Owner" value={owner} options={[{ value: '', label: 'Unassigned' }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} onChange={(o) => setOwner(o?.value || '')} /> : null}
          <TextField label="Tags" value={tags} onChange={setTags} placeholder="hot, subsidy" />
        </FormSection>
      </View>
    </Sheet>
  );
}
