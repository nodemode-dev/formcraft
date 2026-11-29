import { request, type RequestOptions } from './api';

export type AgentPolicy = 'allow' | 'ask' | 'deny';

export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface CatalogueTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations: ToolAnnotations;
  studio: string;
}

export interface CatalogueCommand {
  id: string;
  label: string;
  group: string;
  studio: string;
  description: string;
  params?: Record<string, unknown>;
  mutates: boolean;
  risky: boolean;
}

export interface Catalogue {
  tools: CatalogueTool[];
  commands: CatalogueCommand[];
}

export interface BridgeCall {
  kind: 'call';
  id: string;
  tool: string;
  args: Record<string, unknown>;
  client: string;
}

export interface BridgeApproval {
  kind: 'approval';
  id: string;
  tool: string;
  args: Record<string, unknown>;
  client: string;
  costUsd?: number;
  rememberable?: boolean;
}

export interface BridgeWithdraw {
  kind: 'withdraw';
  id: string;
}

export type BridgeItem = BridgeCall | BridgeApproval | BridgeWithdraw;

export interface ToolImage {
  mime: string;
  base64: string;
}

export interface ToolResult {
  text: string;
  structured?: Record<string, unknown>;
  images?: ToolImage[];
}

export type BridgeAnswer = { ok: true; result: ToolResult } | { ok: false; error: { code: string; message: string } };

export interface AgentClient {
  name: string;
  policy?: AgentPolicy;
  lastSeen?: string | number | null;
  calls?: number;
}

export interface AgentsState {
  allowed: boolean;
  policies: Record<string, AgentPolicy>;
  clients: AgentClient[];
  windowConnected: boolean;
  tokenPath: string;
  defaultPolicy?: AgentPolicy;
}

export interface AgentActivity {
  at: string;
  client: string;
  tool: string;
  status: string;
  ms: number | null;
  id?: string;
}

export const postCatalogue = (body: Catalogue, opts?: RequestOptions): Promise<unknown> => request('POST', '/agents/catalogue', body, opts);

export const nextBridge = (wait: number, opts?: RequestOptions): Promise<BridgeItem | null> =>
  request<BridgeItem | null>('GET', `/agents/bridge/next?wait=${wait}`, undefined, opts);

export const answerBridge = (id: string, body: BridgeAnswer, opts?: RequestOptions): Promise<unknown> =>
  request('POST', `/agents/bridge/${encodeURIComponent(id)}/result`, body, opts);

export const answerApproval = (id: string, allow: boolean, remember = false): Promise<unknown> =>
  request('POST', `/agents/approvals/${encodeURIComponent(id)}`, remember ? { allow, remember } : { allow });

export const getAgentsState = (opts?: RequestOptions): Promise<AgentsState> => request('GET', '/agents/state', undefined, opts);

export const putAgentsState = (patch: { allowed?: boolean; policies?: Record<string, AgentPolicy> }): Promise<AgentsState> =>
  request('PUT', '/agents/state', patch);

export const rotateAgentToken = (): Promise<{ tokenPath: string }> => request('POST', '/agents/token/rotate');

export const getAgentActivity = (opts?: RequestOptions): Promise<{ calls: AgentActivity[] } | AgentActivity[]> =>
  request('GET', '/agents/activity', undefined, opts);

export const stopAgents = (): Promise<unknown> => request('POST', '/agents/stop');
