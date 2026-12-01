import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarCheck, CheckCircle2, Circle, Clock, MessageCircle, Phone, Plus, Snowflake, Target, Trash2 } from 'lucide-react-native';
import { crm, formatDue, LOST_REASONS, quickDue, type BoardLead } from '../../src/lib/apis/crm';
import { useApi } from '../../src/lib/query';
import { formatINR, timeAgo } from '../../src/lib/formatters';
import {
  Avatar, Button, Chips, EmptyState, ErrorState, GroupedItem, GUTTER, IconButton, ListSkeleton, Row, Screen, SearchBar, Segmented, Sheet, space, T, Tap, TextField,
  haptic, useOverlay, useTheme,
} from '../../src/ds';
import { callNumber, openWhatsApp } from '../../src/components/kit';
import type { CrmStage, CrmTask } from '../../src/types';

const compactINR = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(1)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} L` : formatINR(n));

/** CRM Pro: the pipeline by stage, and "My day" (tasks due). */
export default function CrmScreen() {
  const router = useRouter();
  const p = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'pipeline' | 'day'>(params.tab === 'day' ? 'day' : 'pipeline');
  const overview = useApi(['crm', 'overview'], crm.overview, { staleTime: 30_000 });
  const o = overview.data;
  const due = o ? o.tasks.overdue + o.tasks.today : 0;
  return (
    <Screen title="CRM" back large={false} refreshing={overview.refreshing} onRefresh={overview.refresh}
      right={o?.can.manage ? <IconButton tinted icon={<Plus size={18} color={p.accentText} strokeWidth={2.6} />} label="New lead" onPress={() => router.push('/lead-form')} /> : undefined}>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'pipeline', label: 'Pipeline' }, { value: 'day', label: due ? `My day · ${due}` : 'My day' }]} />
      {overview.error ? <ErrorState message={overview.error} onRetry={overview.refresh} /> : !o ? <ListSkeleton /> : tab === 'pipeline' ? <Pipeline overview={o} /> : <MyDay overview={o} />}
    </Screen>
  );
}

function Pipeline({ overview }: { overview: NonNullable<Awaited<ReturnType<typeof crm.overview>>> }) {
  const router = useRouter();
  const p = useTheme();
  const { actions, toast } = useOverlay();
  const pipelines = overview.pipelines;
  const [pipelineId, setPipelineId] = useState(pipelines.find((x) => x.isDefault)?.id || pipelines[0]?.id || '');
  const [owner, setOwner] = useState(overview.can.viewAll ? '' : '');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const board = useApi(['crm', 'board', pipelineId, owner, q], () => crm.board({ pipelineId, owner, q }));
  const columns = board.data?.columns || [];
  const [stageId, setStageId] = useState('');
  useEffect(() => { if (columns.length && !columns.some((c) => c.stage.id === stageId)) setStageId(columns[0].stage.id); }, [columns.map((c) => c.stage.id).join()]);
  const col = columns.find((c) => c.stage.id === stageId);
  const openValue = columns.filter((c) => c.stage.kind === 'open').reduce((s, c) => s + c.value, 0);

  const move = async (lead: BoardLead, stage: CrmStage, lostReason?: string) => {
    try { await crm.move(lead.id, stage.id, { lostReason }); haptic.success(); toast(`Moved to ${stage.name}`); void board.refresh(); }
    catch (e: any) { toast(e.message, 'error'); }
  };
  const askMove = (lead: BoardLead) => actions({
    title: `Move ${lead.prospectName} to`,
    items: (board.data?.pipeline?.stages || []).filter((s) => s.id !== lead.stageId).map((s) => ({
      label: s.name, destructive: s.kind === 'lost',
      onPress: () => (s.kind === 'lost' ? actions({ title: 'Why was it lost?', items: LOST_REASONS.map((r) => ({ label: r, onPress: () => void move(lead, s, r) })) }) : void move(lead, s)),
    })),
  });

  return (
    <>
      <SearchBar value={text} onChange={setText} onSearch={setQ} placeholder="Name, phone, city or LEAD no." />
      <Chips value={owner} onChange={setOwner} options={[{ value: '', label: overview.can.viewAll ? 'Everyone' : 'Mine + new' }, { value: 'me', label: 'Mine' }, { value: 'none', label: 'Unassigned' }]} />
      {pipelines.length > 1 ? <Chips value={pipelineId} onChange={setPipelineId} options={pipelines.map((x) => ({ value: x.id, label: x.name }))} /> : null}
      {board.error ? <ErrorState message={board.error} onRetry={board.refresh} /> : board.loading ? <ListSkeleton /> : (
        <>
          <Chips value={stageId} onChange={setStageId} options={columns.map((c) => ({ value: c.stage.id, label: c.stage.name, count: c.count }))} />
          <T variant="footnote" color="secondary" style={{ paddingHorizontal: space.l }}>
            {col ? `${col.count} lead${col.count === 1 ? '' : 's'}${col.value ? ` · ${compactINR(col.value)}` : ''}${col.stage.kind === 'open' ? ` · ${col.stage.winProbability}% chance` : ' · last 60 days'}` : ''}{openValue ? `  ·  Open pipeline ${compactINR(openValue)}` : ''}
          </T>
          {!col?.leads.length ? (
            <EmptyState icon={<Target size={44} color={p.tertiary} />} title={q ? 'No leads match' : 'Nothing in this stage'} message={col?.stage.kind === 'open' ? 'Leads from your website, Facebook and IndiaMART land in the first stage automatically.' : undefined} />
          ) : (
            <View>
              {col.leads.map((l, i) => {
                const dueInfo = l.nextTaskAt ? formatDue(l.nextTaskAt) : null;
                return (
                  <GroupedItem key={l.id} index={i} count={col.leads.length} inset={68}>
                    <Row icon={<Avatar name={l.prospectName} />} title={l.prospectName}
                      subtitle={[l.city, l.leadSource, l.dealValue ? compactINR(l.dealValue) : l.proposedCapacityKw ? `${l.proposedCapacityKw} kW` : null, overview.can.viewAll ? l.ownerName || 'Unassigned' : null].filter(Boolean).join(' · ')}
                      accessory={l.rotting ? <Snowflake size={16} color={p.blue} /> : dueInfo ? <T variant="caption" color={dueInfo.overdue ? 'red' : 'secondary'}>{dueInfo.text}</T> : undefined}
                      onPress={() => router.push({ pathname: '/crm-lead/[id]', params: { id: l.id } })}
                      onLongPress={() => actions({ title: l.prospectName, items: [
                        { label: 'Call', icon: <Phone size={20} color={p.accentText} />, onPress: () => callNumber(l.phone) },
                        { label: 'WhatsApp', icon: <MessageCircle size={20} color={p.green} />, onPress: () => openWhatsApp(l.phone) },
                        ...(overview.can.manage ? [{ label: 'Move to stage…', icon: <Target size={20} color={p.accentText} />, onPress: () => askMove(l) }] : []),
                      ] })} />
                  </GroupedItem>
                );
              })}
            </View>
          )}
        </>
      )}
    </>
  );
}

type DayView = 'overdue' | 'today' | 'upcoming' | 'done';

function MyDay({ overview }: { overview: NonNullable<Awaited<ReturnType<typeof crm.overview>>> }) {
  const router = useRouter();
  const p = useTheme();
  const { actions, toast } = useOverlay();
  const [view, setView] = useState<DayView>(overview.tasks.overdue ? 'overdue' : 'today');
  const [who, setWho] = useState(overview.can.viewAll ? 'me' : '');
  const list = useApi(['crm', 'tasks', view, who], () => crm.tasks({ view, assignedTo: who || undefined }));
  const counts = list.data?.counts || overview.tasks;
  const [doneFor, setDoneFor] = useState<CrmTask | null>(null);

  const change = async (t: CrmTask, body: Parameters<typeof crm.updateTask>[1], msg: string) => {
    try { await crm.updateTask(t.id, body); haptic.success(); toast(msg); void list.refresh(); } catch (e: any) { toast(e.message, 'error'); }
  };
  const menu = (t: CrmTask) => actions({ title: t.title, items: [
    ...(t.leadPhone ? [{ label: `Call ${t.leadName}`, icon: <Phone size={20} color={p.accentText} />, onPress: () => callNumber(t.leadPhone!) },
      { label: 'WhatsApp', icon: <MessageCircle size={20} color={p.green} />, onPress: () => openWhatsApp(t.leadPhone!) }] : []),
    ...(t.status === 'Open' && overview.can.manage ? [
      { label: 'Mark done', icon: <CheckCircle2 size={20} color={p.green} />, onPress: () => setDoneFor(t) },
      { label: 'In 2 hours', icon: <Clock size={20} color={p.accentText} />, onPress: () => void change(t, { dueAt: quickDue('later').toISOString() }, 'Moved') },
      { label: 'Tomorrow morning', icon: <Clock size={20} color={p.accentText} />, onPress: () => void change(t, { dueAt: quickDue('tomorrow').toISOString() }, 'Moved to tomorrow') },
      { label: 'Delete task', destructive: true, icon: <Trash2 size={20} color={p.red} />, onPress: async () => { try { await crm.deleteTask(t.id); void list.refresh(); } catch (e: any) { toast(e.message, 'error'); } } },
    ] : []),
  ] });

  const tasks = list.data?.tasks || [];
  return (
    <>
      <Chips value={view} onChange={setView} options={[
        { value: 'overdue', label: 'Overdue', count: counts.overdue }, { value: 'today', label: 'Today', count: counts.today },
        { value: 'upcoming', label: 'Upcoming', count: counts.upcoming }, { value: 'done', label: 'Done' },
      ]} />
      {overview.can.viewAll ? <Chips value={who} onChange={setWho} options={[{ value: 'me', label: 'My tasks' }, { value: '', label: 'Everyone' }]} /> : null}
      {list.error ? <ErrorState message={list.error} onRetry={list.refresh} /> : list.loading ? <ListSkeleton /> : !tasks.length ? (
        <EmptyState icon={<CalendarCheck size={44} color={p.tertiary} />} title={view === 'overdue' ? 'Nothing overdue' : view === 'today' ? 'Nothing left for today' : view === 'done' ? 'Nothing done yet' : 'Nothing planned'}
          message={view === 'done' ? undefined : "Open a lead and log what happened — you can plan the next call or visit right there."} />
      ) : (
        <View>
          {tasks.map((t, i) => {
            const d = formatDue(t.dueAt);
            const open = t.status === 'Open';
            return (
              <GroupedItem key={t.id} index={i} count={tasks.length}>
                <Row
                  icon={<Tap onPress={() => open && overview.can.manage && setDoneFor(t)} hitSlop={10} accessibilityLabel={open ? `Mark ${t.title} done` : 'Done'}>{open ? <Circle size={24} color={p.tertiary} /> : <CheckCircle2 size={24} color={p.green} />}</Tap>}
                  title={t.title}
                  subtitle={[t.type, t.leadName, overview.can.viewAll && who !== 'me' ? t.assigneeName : null, !open && t.outcome ? t.outcome : null].filter(Boolean).join(' · ')}
                  accessory={<T variant="caption" color={open && d.overdue ? 'red' : 'secondary'}>{open ? d.text : t.completedAt ? timeAgo(t.completedAt) : ''}</T>}
                  onPress={() => (t.leadId ? router.push({ pathname: '/crm-lead/[id]', params: { id: t.leadId } }) : menu(t))}
                  onLongPress={() => menu(t)} />
              </GroupedItem>
            );
          })}
        </View>
      )}
      <DoneSheet task={doneFor} onClose={() => setDoneFor(null)} onDone={(outcome) => { const t = doneFor!; setDoneFor(null); void change(t, { status: 'Done', outcome }, 'Done'); }} />
    </>
  );
}

export function DoneSheet({ task, onClose, onDone }: { task: CrmTask | null; onClose: () => void; onDone: (outcome: string) => void }) {
  const [text, setText] = useState('');
  useEffect(() => { if (task) setText(''); }, [task?.id]);
  return (
    <Sheet visible={!!task} onClose={onClose} title="Mark done" footer={<Button title="Done" onPress={() => onDone(text.trim())} style={{ flex: 1 }} />}>
      <View style={{ paddingHorizontal: GUTTER, gap: space.m }}>
        <T variant="subhead" color="secondary">{task?.title}</T>
        <TextField label="What happened?" value={text} onChange={setText} multiline placeholder="Optional — e.g. Reached, sending quote today" />
      </View>
    </Sheet>
  );
}
