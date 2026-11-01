import { defaultInsets } from '../view/framing';
import type { SceneContext } from '../context';

export interface InsetEdges {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

type Side = 'right' | 'bottom' | 'left';
type Sides = Record<Side, number>;

const SIDES: readonly Side[] = ['right', 'bottom', 'left'];

interface Ledger {
  reports: Map<string, Sides>;
  sent: string;
}

const ledgers = new WeakMap<object, Ledger>();

function ledgerFor(ctx: Pick<SceneContext, 'view' | 'editor'>): Ledger {
  let ledger = ledgers.get(ctx.view);
  if (!ledger) {
    ledger = { reports: new Map(), sent: '' };
    ledgers.set(ctx.view, ledger);
    ctx.editor.on('mode', () => apply(ctx));
  }
  return ledger;
}

function apply(ctx: Pick<SceneContext, 'view' | 'editor'>): void {
  const ledger = ledgerFor(ctx);
  const floor = defaultInsets(ctx.editor.mode === 'record');
  const total: Sides = { right: 0, bottom: 0, left: 0 };
  for (const report of ledger.reports.values()) for (const side of SIDES) total[side] += report[side];
  const next = {
    right: Math.max(floor.right, total.right),
    bottom: Math.max(floor.bottom, total.bottom),
    left: Math.max(floor.left, total.left),
  };
  const key = `${next.right}|${next.bottom}|${next.left}`;
  if (key === ledger.sent) return;
  ledger.sent = key;
  ctx.view.setInsets(next);
}

export function setInset(ctx: Pick<SceneContext, 'view' | 'editor'>, part: string, edges: InsetEdges | null): void {
  const ledger = ledgerFor(ctx);
  const report: Sides = { right: 0, bottom: 0, left: 0 };
  for (const side of SIDES) {
    const value = edges?.[side];
    report[side] = typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  }
  if (report.right + report.bottom + report.left === 0) ledger.reports.delete(part);
  else ledger.reports.set(part, report);
  apply(ctx);
}
