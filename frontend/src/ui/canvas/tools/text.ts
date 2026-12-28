import { hitTest, type Point } from '../../../engine/canvas/geometry';
import { newTextNode } from '../../../engine/canvas/nodes';
import type { CanvasStore, NodePatch } from '../../../engine/canvas/store';
import type { TextNode } from '../../../engine/canvas/types';
import type { CanvasStage } from '../stage/stage';
import { fontsReady, measureText } from '../stage/render';
import type { ToolState, TextStyle } from './state';
import { t } from '../../i18n';
import { panToField } from '../../typing';

interface Session {
  id: string | null;
  at: Point;
  node: TextNode;
}

export class TextController {
  private readonly box: HTMLTextAreaElement;
  private session: Session | null = null;
  private closedAt = 0;

  constructor(
    host: HTMLElement,
    private readonly store: CanvasStore,
    private readonly stage: CanvasStage,
    private readonly tools: ToolState,
  ) {
    const box = document.createElement('textarea');
    box.className = 'fc-cv-textedit';
    box.hidden = true;
    box.spellcheck = false;
    box.setAttribute('aria-label', t('Text'));
    box.setAttribute('wrap', 'off');
    host.appendChild(box);
    this.box = box;
    box.addEventListener('input', () => this.layout());
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        e.stopPropagation();
        this.commit();
      }
      e.stopPropagation();
    });
    box.addEventListener('blur', () => this.commit());
    stage.on('view', () => this.layout());
    panToField(box, host, (dy) => stage.panBy(0, dy));
    tools.on('change', () => this.restyle());
    store.on('reset', () => this.cancel());
    store.on('base', () => this.cancel());
  }

  get editing(): boolean {
    return this.session !== null;
  }

  textAt(p: Point): Readonly<TextNode> | null {
    const hit = hitTest(this.store.nodes, p.x, p.y, 4 / this.stage.zoom);
    return hit && hit.kind === 'text' && !hit.locked ? hit : null;
  }

  down(p: Point): void {
    if (performance.now() - this.closedAt < 250) return;
    if (this.session) {
      this.commit();
      return;
    }
    const hit = this.textAt(p);
    if (hit) this.edit(hit.id);
    else this.start(p);
  }

  start(p: Point): void {
    const node = newTextNode(p, this.tools.text);
    node.y -= (node.size * node.lineHeight) / 2;
    this.open({ id: null, at: p, node });
  }

  edit(id: string): void {
    const n = this.store.node(id);
    if (!n || n.kind !== 'text' || n.locked) return;
    this.tools.setTextStyle({ font: n.font, size: n.size, weight: n.weight, colour: n.colour, align: n.align, lineHeight: n.lineHeight });
    this.open({ id, at: { x: n.x, y: n.y }, node: { ...n } });
  }

  private open(s: Session): void {
    this.session = s;
    this.stage.setSkip(s.id);
    this.box.value = s.node.text;
    this.box.hidden = false;
    this.restyle();
    void fontsReady([s.node]).then(() => this.layout());
    requestAnimationFrame(() => {
      this.box.focus({ preventScroll: true });
      this.box.select();
    });
  }

  private restyle(): void {
    const s = this.session;
    if (!s) return;
    const st: TextStyle = this.tools.text;
    s.node = { ...s.node, ...st };
    const b = this.box.style;
    b.fontFamily = `"${st.font}"`;
    b.fontWeight = String(st.weight);
    b.fontSize = `${st.size}px`;
    b.lineHeight = `${st.size * st.lineHeight}px`;
    b.color = st.colour;
    b.textAlign = st.align;
    this.layout();
  }

  private layout(): void {
    const s = this.session;
    if (!s) return;
    s.node.text = this.box.value;
    const m = measureText({ ...s.node, text: s.node.text || ' ' });
    const n = s.node;
    const v = this.stage.canvasToView(n.x, n.y);
    const b = this.box.style;
    b.width = `${m.width + n.size * 0.6}px`;
    b.height = `${m.height}px`;
    b.transform = `translate(${v.x}px, ${v.y}px) rotate(${n.rotation}deg) scale(${n.scaleX * this.stage.zoom}, ${n.scaleY * this.stage.zoom})`;
  }

  commit(): void {
    const s = this.session;
    if (!s) return;
    this.session = null;
    this.closedAt = performance.now();
    this.box.hidden = true;
    this.stage.setSkip(null);
    const text =this.box.value.replace(/\s+$/u, '');
    const m = measureText({ ...s.node, text: text || ' ' });
    if (s.id) {
      if (!text) this.store.delete([s.id]);
      else {
        const st = this.tools.text;
        const patch: NodePatch = { text, width: m.width, height: m.height, font: st.font, size: st.size, weight: st.weight, colour: st.colour, align: st.align, lineHeight: st.lineHeight };
        this.store.updateNodes([{ id: s.id, patch }], 'Edit text');
        this.store.select([s.id]);
      }
    } else if (text) {
      this.store.addNode({ ...s.node, text, width: m.width, height: m.height }, true);
    }
    this.stage.view.focus({ preventScroll: true });
  }

  cancel(): void {
    if (!this.session) return;
    this.session = null;
    this.box.hidden = true;
    this.stage.setSkip(null);
  }

  applyToSelection(patch: Partial<TextStyle>): void {
    const ids = this.store.selectedNodes().filter((n) => n.kind === 'text' && !n.locked);
    if (!ids.length || this.session) return;
    this.store.updateNodes(
      ids.map((n) => {
        const next = { ...(n as TextNode), ...patch };
        const m = measureText(next);
        return { id: n.id, patch: { ...patch, width: m.width, height: m.height } };
      }),
      'Text style',
    );
  }
}
