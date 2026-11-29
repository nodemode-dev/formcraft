import { request, type RequestOptions } from './api';

export type AgentPolicy = 'allow' | 'session' | 'ask' | 'deny';
export type AgentLevel = AgentPolicy | 'project';
export type ApprovalScope = 'once' | 'session' | 'project' | 'allow';
export type ApprovalRisk = 'normal' | 'spend' | 'risky';

export interface AgentGrant {
  client: string;
  scope: 'allow' | 'project' | 'remembered' | 'session';
  key: string;
  label: string;
  project?: string;
}

export interface AgentProject {
  id: string;
  name: string;
}

export interface AgentSpend {
  on: boolean;
  limitUsd: number;
}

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
  title?: string;
  risk?: ApprovalRisk;
  keepable?: boolean;
  level?: AgentLevel;
  project?: AgentProject | null;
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
  level?: AgentLevel;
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
  grants?: AgentGrant[];
  spend?: AgentSpend;
  project?: AgentProject | null;
}

export interface AgentsPatch {
  allowed?: boolean;
  policies?: Record<string, AgentPolicy>;
  level?: { client: string; level: AgentLevel };
  spend?: AgentSpend;
  revoke?: { client: string; scope: AgentGrant['scope']; key: string };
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

export const nextBridge = (wait: number, opts?: RequestOptions, project?: string | null): Promise<BridgeItem | null> =>
  request<BridgeItem | null>('GET', `/agents/bridge/next?wait=${wait}${project === undefined ? '' : `&project=${encodeURIComponent(project ?? '')}`}`, undefined, opts);

export const answerBridge = (id: string, body: BridgeAnswer, opts?: RequestOptions): Promise<unknown> =>
  request('POST', `/agents/bridge/${encodeURIComponent(id)}/result`, body, opts);

export const answerApproval = (id: string, allow: boolean, remember = false, scope: ApprovalScope = 'once', project?: string | null): Promise<unknown> =>
  request('POST', `/agents/approvals/${encodeURIComponent(id)}`, { allow, ...(remember ? { remember } : {}), ...(scope !== 'once' ? { scope } : {}), ...(project === undefined ? {} : { project: project ?? '' }) });

export const getAgentsState = (opts?: RequestOptions): Promise<AgentsState> => request('GET', '/agents/state', undefined, opts);

export const putAgentsState = (patch: AgentsPatch): Promise<AgentsState> =>
  request('PUT', '/agents/state', patch);

export const rotateAgentToken = (): Promise<{ tokenPath: string }> => request('POST', '/agents/token/rotate');

export const getAgentActivity = (opts?: RequestOptions): Promise<{ calls: AgentActivity[] } | AgentActivity[]> =>
  request('GET', '/agents/activity', undefined, opts);

export const stopAgents = (): Promise<unknown> => request('POST', '/agents/stop');
