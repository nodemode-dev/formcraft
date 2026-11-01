import { priceSummary } from '../../engine/labels';
import type { Plan, WindowModel } from '../../io/api';
import { el, patchList, q, setHidden, setText } from '../dom';
import { icon } from '../icons';
import { onLanguage, relabel, t, tn } from '../i18n';
import { PickPop } from '../prompt/pick-pop';
import { PROVIDER_NAME } from './defs';

function money(n: number): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n);
  } catch {
    return `$${n.toFixed(2)}`;
  }
}

function totalText(usd: number | null): string {
  if (usd === null) return t('Price not published');
  if (usd <= 0) return t('Free');
  return t('about {price}').replace('{price}', money(usd));
}

class CostCard {
  readonly pop: PickPop;
  private readonly total: HTMLElement;
  private readonly per: HTMLElement;
  private readonly count: HTMLElement;
  private readonly basis: HTMLElement;
  private readonly basisRow: HTMLElement;
  private readonly price: HTMLElement;
  private readonly warn: HTMLElement;
  private readonly note: HTMLElement;
  private model: WindowModel | null = null;
  private plan: Plan | null = null;

  constructor(anchor: HTMLElement, hooks: { onOpen(card: CostCard): void; onClose(card: CostCard): void }) {
    this.pop = new PickPop({ anchor, label: 'Cost estimate', className: 'fc-cost-pop', prefer: 'up', align: 'end', onOpen: () => hooks.onOpen(this), onClose: () => hooks.onClose(this) });
    this.pop.el.innerHTML =
      `<div class="fc-cost"><span class="fc-pop-title" data-en="Cost estimate"></span><output class="fc-cost-total" data-k="total"></output>` +
      `<dl class="fc-cost-rows">` +
      `<div class="fc-cost-row"><dt data-en="Per job"></dt><dd data-k="per"></dd></div>` +
      `<div class="fc-cost-row"><dt data-en="Jobs"></dt><dd data-k="count"></dd></div>` +
      `<div class="fc-cost-row" data-k="basis-row"><dt data-en="Basis"></dt><dd data-k="basis"></dd></div>` +
      `<div class="fc-cost-row"><dt data-en="Model price"></dt><dd data-k="price"></dd></div></dl>` +
      `<ul class="fc-cost-warn" hidden></ul><p class="fc-cost-note"></p></div>`;
    relabel(this.pop.el);
    this.total = q(this.pop.el, '[data-k="total"]');
    this.per = q(this.pop.el, '[data-k="per"]');
    this.count = q(this.pop.el, '[data-k="count"]');
    this.basis = q(this.pop.el, '[data-k="basis"]');
    this.basisRow = q(this.pop.el, '[data-k="basis-row"]');
    this.price = q(this.pop.el, '[data-k="price"]');
    this.warn = q(this.pop.el, '.fc-cost-warn');
    this.note = q(this.pop.el, '.fc-cost-note');
    onLanguage(() => {
      relabel(this.pop.el);
      this.paint(this.model, this.plan);
    });
  }

  get isOpen(): boolean {
    return this.pop.isOpen;
  }

  paint(model: WindowModel | null, plan: Plan | null): void {
    this.model = model;
    this.plan = plan;
    if (!plan) return;
    const cost = plan.cost;
    const provider = model ? PROVIDER_NAME[model.provider] : t('the provider');
    setText(this.total, totalText(cost.usd));
    setText(this.per, cost.perJob === null || cost.perJob === undefined ? t('Not published') : money(cost.perJob));
    setText(this.count, tn(plan.jobs, '{n} job', '{n} jobs'));
    setText(this.basis, cost.basis ? t(cost.basis) : '');
    setHidden(this.basisRow, !cost.basis);
    setText(this.price, model ? t(priceSummary(model.price)) : '');
    setText(this.note, t('This is an estimate from {provider}\'s published prices. The bill comes from {provider}.').split('{provider}').join(provider));
    const warnings = Array.from(new Set(plan.warnings));
    patchList(this.warn, warnings, {
      key: (w) => w,
      create: (w) => {
        const node = el(`<li class="fc-cost-wi"><span class="fc-cost-wg">${icon('warning', 12)}</span><span class="fc-cost-wt"></span></li>`);
        setText(q(node, '.fc-cost-wt'), w);
        return node;
      },
      update: () => undefined,
    });
    setHidden(this.warn, warnings.length === 0);
  }
}

export class CostView {
  private readonly cards = new WeakMap<HTMLElement, CostCard>();
  private live: CostCard | null = null;
  private model: WindowModel | null = null;
  private plan: Plan | null = null;

  toggle(anchor: HTMLElement, model: WindowModel | null, plan: Plan | null): void {
    this.model = model;
    this.plan = plan;
    let card = this.cards.get(anchor);
    if (!card) {
      card = new CostCard(anchor, {
        onOpen: (c) => {
          this.live = c;
          c.paint(this.model, this.plan);
        },
        onClose: (c) => {
          if (this.live === c) this.live = null;
        },
      });
      this.cards.set(anchor, card);
    }
    if (card.isOpen) card.pop.close(true);
    else if (plan) card.pop.open();
  }

  update(model: WindowModel | null, plan: Plan | null): void {
    this.model = model;
    this.plan = plan;
    if (!this.live) return;
    if (plan) this.live.paint(model, plan);
    else this.live.pop.close();
  }
}
