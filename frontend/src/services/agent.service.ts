import { api } from './auth.service';
import type {
  Agent,
  UserWithAgent,
  AgentAssignment,
  DocumentacionAgente,
  EjecucionAgente,
  ResumenActividadAgentes,
  PreguntaAgente,
  ResumenPreguntasAgentes,
  PromptReal,
  OficinaAgentes,
  PrecioModelo,
} from '../types/agent';

export async function getAgents(): Promise<UserWithAgent[]> {
  const res = await api.get('/admin/agents');
  return res.data;
}

export async function getAgentCatalog(): Promise<(Agent & { _count: { userLinks: number } })[]> {
  const res = await api.get('/admin/agents/catalog');
  return res.data;
}

export async function getAgentAssignments(): Promise<AgentAssignment[]> {
  const res = await api.get('/admin/agents/assignments');
  return res.data;
}

export async function getAgentByUser(userId: number): Promise<Agent[]> {
  const res = await api.get(`/admin/agents/user/${userId}`);
  return res.data;
}

export async function createAgent(data: {
  userId: number;
  name: string;
  systemMsg: string;
  scope?: string;
}): Promise<Agent> {
  const res = await api.post('/admin/agents', data);
  return res.data;
}

export async function updateAgent(
  id: number,
  data: { name?: string; systemMsg?: string; scope?: string; isActive?: boolean },
): Promise<Agent> {
  const res = await api.patch(`/admin/agents/${id}`, data);
  return res.data;
}

export async function deleteAgent(id: number): Promise<void> {
  await api.delete(`/admin/agents/${id}`);
}

export async function assignAgent(agentId: number, userId: number): Promise<void> {
  await api.post(`/admin/agents/${agentId}/assign/${userId}`);
}

export async function unassignAgent(agentId: number, userId: number): Promise<void> {
  await api.delete(`/admin/agents/${agentId}/assign/${userId}`);
}

export async function getAvailableAgents(): Promise<{ agents: Agent[]; defaultAgent: Agent | null }> {
  const res = await api.get('/agents/available');
  return res.data;
}

export async function setActiveAgent(agentId: number | null): Promise<{ id: number; activeAgentId: number | null }> {
  const res = await api.patch('/users/me/active-agent', { agentId });
  return res.data;
}

export async function getAgentDocs(): Promise<DocumentacionAgente[]> {
  const res = await api.get('/admin/agents/docs');
  return res.data;
}

export async function getAgentRuns(filtros: {
  agentId?: number;
  agentNombre?: string;
  exito?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; items: EjecucionAgente[] }> {
  const res = await api.get('/admin/agents/runs', { params: filtros });
  return res.data;
}

export async function getAgentRunsSummary(dias = 30): Promise<ResumenActividadAgentes> {
  const res = await api.get('/admin/agents/runs/summary', { params: { dias } });
  return res.data;
}

export async function getAgentHistory(filtros: {
  agentId?: number;
  userId?: number;
  desde?: string;
  hasta?: string;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; items: PreguntaAgente[] }> {
  const res = await api.get('/admin/agents/history', { params: filtros });
  return res.data;
}

export async function getAgentHistorySummary(dias = 30): Promise<ResumenPreguntasAgentes> {
  const res = await api.get('/admin/agents/history/summary', { params: { dias } });
  return res.data;
}

export async function getAgentPrompt(agentId: number): Promise<PromptReal> {
  const res = await api.get(`/admin/agents/prompt/${agentId}`);
  return res.data;
}

/** Oficina de agentes: quién hace qué ahora, por área. Solo lectura. */
export async function getOficinaAgentes(): Promise<OficinaAgentes> {
  const res = await api.get('/admin/agents/oficina');
  return res.data;
}

export async function getPreciosModelos(): Promise<PrecioModelo[]> {
  const res = await api.get('/admin/agents/oficina/precios');
  return res.data.precios;
}

export async function guardarPreciosModelos(precios: PrecioModelo[]): Promise<PrecioModelo[]> {
  const res = await api.put('/admin/agents/oficina/precios', { precios });
  return res.data.precios ?? precios;
}
