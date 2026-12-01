import { http, qs } from '../api';
import type { CrmBoardColumn, CrmPipeline, CrmTask, CrmTaskStatus, CrmTaskType, CrmTimelineItem, InteractionType, Lead, LeadFollowUp, LeadSource, LeadStatus } from '../../types';

// CRM Pro (same endpoints as the web: SAAS-Solar/server/routes/crm.routes.ts).

export type BoardLead = CrmBoardColumn['leads'][number];
export interface CrmStaff { id: string; name: string; email: string }
export interface CrmOverview {
  pipelines: CrmPipeline[]; staff: CrmStaff[]; tasks: { overdue: number; today: number; upcoming: number };
  sources: LeadSource[]; statuses: LeadStatus[]; can: { viewAll: boolean; manage: boolean; settings: boolean }; me: string;
}
export interface CrmLeadDetail {
  lead: Lead & { ownerName?: string }; pipeline: CrmPipeline; timeline: CrmTimelineItem[]; tasks: CrmTask[]; followUps: LeadFollowUp[];
  quotations: { id: string; quotationNumber: string; title: string; status: string; totalAmount: number; createdAt: string }[];
  duplicate: { id: string; name: string; customId: string; status: LeadStatus } | null;
  existingCustomer: { id: string; name: string; customId: string } | null;
}
type TaskCounts = { overdue: number; today: number; upcoming: number };

export const crm = {
  overview: () => http.get<CrmOverview>('/crm/overview'),
  board: (f: { pipelineId?: string; owner?: string; q?: string }) => http.get<{ pipeline: CrmPipeline | null; columns: CrmBoardColumn[] }>(`/crm/board${qs(f)}`),
  lead: (id: string) => http.get<CrmLeadDetail>(`/crm/leads/${id}`),
  createLead: (body: Record<string, unknown>) => http.post<{ lead: Lead }>('/crm/leads', body),
  updateLead: (id: string, body: Record<string, unknown>) => http.patch<{ lead: Lead }>(`/crm/leads/${id}`, body),
  move: (id: string, stageId: string, extra: { lostReason?: string; customerId?: string } = {}) => http.post<{ lead: Lead }>(`/crm/leads/${id}/move`, { stageId, ...extra }),
  logActivity: (id: string, body: { type: InteractionType; summary: string; nextAt?: string; nextType?: CrmTaskType; completeTaskId?: string }) =>
    http.post<{ ok: true; task: CrmTask | null }>(`/crm/leads/${id}/activity`, body),
  deleteLead: (id: string) => http.del<{ success: true }>(`/crm/leads/${id}`),
  tasks: (f: { view?: string; assignedTo?: string; leadId?: string }) => http.get<{ tasks: CrmTask[]; counts: TaskCounts }>(`/crm/tasks${qs(f)}`),
  createTask: (body: { leadId?: string; title: string; type: CrmTaskType; dueAt: string; assignedTo?: string }) => http.post<{ task: CrmTask }>('/crm/tasks', body),
  updateTask: (id: string, body: Partial<{ title: string; dueAt: string; status: CrmTaskStatus; outcome: string }>) => http.patch<{ task: CrmTask }>(`/crm/tasks/${id}`, body),
  deleteTask: (id: string) => http.del<{ success: true }>(`/crm/tasks/${id}`),
};

/** When a task is due, from a day and a time-of-day choice. */
export const DUE_TIMES = [
  { value: '10:30', label: 'Morning' }, { value: '15:00', label: 'Afternoon' }, { value: '18:00', label: 'Evening' },
] as const;
export function dueAt(day: string, time: string): string {
  const [h, m] = time.split(':').map(Number);
  const d = new Date(`${day}T00:00:00`);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}
export function quickDue(kind: 'later' | 'tomorrow' | 'nextweek'): Date {
  const d = new Date();
  if (kind === 'later') { d.setHours(d.getHours() + 2, 0, 0, 0); return d; }
  d.setDate(d.getDate() + (kind === 'tomorrow' ? 1 : 7)); d.setHours(10, 30, 0, 0); return d;
}
export function formatDue(iso: string): { text: string; overdue: boolean; today: boolean } {
  const d = new Date(iso);
  const now = new Date();
  const today = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now.getTime() + 86400_000).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return { text: today ? `Today ${time}` : tomorrow ? `Tomorrow ${time}` : `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${time}`, overdue: d.getTime() < now.getTime(), today };
}
export const LOST_REASONS = ['Price too high', 'Went with another company', 'Not interested right now', 'Roof / site not suitable', 'Could not reach them', 'Loan / finance not approved'];
export const TASK_TYPES: CrmTaskType[] = ['Call', 'Site Visit', 'Meeting', 'WhatsApp', 'Email', 'Other'];
