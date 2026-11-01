import { boneKey } from '../../../engine/scene/bones';
import type { Pose } from '../../../engine/scene/types';
import { confirmAction, promptName } from '../../dialogs';
import { el, patchList, q, setDisabled, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import type { SceneContext } from '../context';
import { poseHips } from '../kit';
import { pos } from '../kit/rig';
import { addSaved, fromSaved, onSavedChange, removeSaved, renameSaved, savedPoses, toSaved, MAX_NAME, type SavedPose } from './saved';
import { anchorUnit, capturePoseOf, type RigInfo, type Rigs } from './rigs';

const KIT_UNIT = pos('Hips')[1];

export class PoseLibrary {
  readonly root: HTMLElement;
  onChange: (() => void) | null = null;

  private readonly kitGrid: HTMLElement;
  private readonly mine: HTMLElement;
  private readonly note: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly name: HTMLInputElement;
  private readonly save: HTMLButtonElement;
  private readonly reset: HTMLButtonElement;
  private thumbsAsked = false;
  private opened = false;

  constructor(private readonly ctx: SceneContext, private readonly rigs: Rigs) {
    this.root = el(
      `<section class="fc-pz-pop" hidden role="dialog" aria-label="${t('Poses')}">` +
        `<header class="fc-pz-pop-head"><span class="fc-pz-pop-title">${t('Poses')}</span>` +
        `<button type="button" class="cv-icon-btn" data-act="close" title="${t('Close')}" aria-label="${t('Close')}">${icon('close', 14)}</button></header>` +
        '<div class="fc-pz-pop-body">' +
        '<p class="fc-pz-note"></p>' +
        `<h4 class="fc-pz-sub">${t('Starter poses')}</h4><div class="fc-pz-grid" data-role="kit"></div>` +
        `<h4 class="fc-pz-sub">${t('My poses')}</h4><div class="fc-pz-mine" data-role="mine"></div>` +
        `<p class="fc-pz-empty">${t('Poses you save will appear here.')}</p>` +
        '</div>' +
        '<footer class="fc-pz-pop-foot">' +
        `<input class="cv-input fc-pz-name" type="text" maxlength="${MAX_NAME}" spellcheck="false" autocomplete="off" placeholder="${t('Pose name')}" aria-label="${t('Pose name')}">` +
        `<button type="button" class="cv-btn cv-btn-primary" data-act="save">${t('Save current pose')}</button>` +
        `<button type="button" class="cv-btn" data-act="reset">${icon('refresh', 14)}<span>${t('Reset to rest')}</span></button>` +
        '</footer></section>',
    );
    this.kitGrid = q(this.root, '[data-role="kit"]');
    this.mine = q(this.root, '[data-role="mine"]');
    this.note = q(this.root, '.fc-pz-note');
    this.empty = q(this.root, '.fc-pz-empty');
    this.name = q<HTMLInputElement>(this.root, '.fc-pz-name');
    this.save = q<HTMLButtonElement>(this.root, '[data-act="save"]');
    this.reset = q<HTMLButtonElement>(this.root, '[data-act="reset"]');
    for (const item of ctx.kit.items.filter((i) => i.category === 'poses')) {
      const card = el<HTMLButtonElement>(
        `<button type="button" class="fc-pz-card" data-kit="${item.id}" title="${item.description.replace(/"/g, '&quot;')}">` +
          `<span class="fc-pz-thumb">${icon('poseFigure', 22)}</span><span class="fc-pz-card-name"></span></button>`,
      );
      setText(q(card, '.fc-pz-card-name'), t(item.name));
      this.kitGrid.append(card);
    }
    ctx.slots.modal.append(this.root);
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('keydown', this.onKey);
    onSavedChange(() => this.paintMine());
    this.paintMine();
  }

  get isOpen(): boolean {
    return this.opened;
  }

  target(): string | null {
    const { editor, store } = this.ctx;
    return editor.poseTarget ?? (store.selected && this.rigs.get(store.selected) ? store.selected : null);
  }

  show(): void {
    if (this.opened) return;
    this.opened = true;
    setHidden(this.root, false);
    this.refresh();
    this.askThumbs();
    this.onChange?.();
  }

  hide(): void {
    if (!this.opened) return;
    this.opened = false;
    setHidden(this.root, true);
    if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.onChange?.();
  }

  toggle(): void {
    if (this.opened) this.hide();
    else this.show();
  }

  refresh(): void {
    const id = this.target();
    const rig = id ? this.rigs.get(id) : null;
    const obj = id ? this.ctx.store.object(id) : undefined;
    const usable = !!rig && !!obj && !obj.locked;
    setText(this.note, !rig ? t('Select a character or rigged model to use poses.') : obj?.locked ? t('Unlock this object to change its pose.') : t('Click a pose to apply it to the selected character.'));
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('button[data-kit], button[data-apply], button[data-act="save"], button[data-act="reset"]')) setDisabled(b, !usable);
    setDisabled(this.name, !usable);
  }

  private askThumbs(): void {
    if (this.thumbsAsked) return;
    this.thumbsAsked = true;
    const cards = Array.from(this.kitGrid.querySelectorAll<HTMLElement>('[data-kit]'));
    void (async () => {
      for (const card of cards) {
        try {
          const url = await this.ctx.kit.thumb(card.dataset.kit ?? '');
          const holder = q(card, '.fc-pz-thumb');
          const img = el<HTMLImageElement>(`<img alt="" draggable="false" src="${url}">`);
          await img.decode().catch(() => undefined);
          holder.append(img);
          requestAnimationFrame(() => img.classList.add('is-in'));
        } catch {
          return;
        }
      }
    })();
  }

  private paintMine(): void {
    const list = savedPoses();
    patchList(this.mine, list, {
      key: (p) => p.id,
      create: (p) => {
        const row = el(
          `<div class="fc-pz-row"><button type="button" class="fc-pz-apply" data-apply></button>` +
            `<button type="button" class="cv-icon-btn" data-act="rename" title="${t('Rename')}" aria-label="${t('Rename')}">${icon('pencil', 14)}</button>` +
            `<button type="button" class="cv-icon-btn" data-act="delete" title="${t('Delete')}" aria-label="${t('Delete')}">${icon('trash', 14)}</button></div>`,
        );
        row.dataset.key = p.id;
        setText(q(row, '[data-apply]'), p.name);
        return row;
      },
      update: (row, p) => setText(q(row, '[data-apply]'), p.name),
    });
    setHidden(this.empty, list.length > 0);
    this.refresh();
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' && e.target === this.name) {
      e.preventDefault();
      e.stopPropagation();
      this.saveCurrent();
      return;
    }
    if (e.key === 'Escape' && (e.target === this.name || e.target instanceof HTMLInputElement)) {
      e.stopPropagation();
      this.name.blur();
      this.hide();
    }
  };

  private readonly onClick = (e: MouseEvent): void => {
    const t0 = e.target instanceof Element ? e.target : null;
    if (!t0) return;
    const kitCard = t0.closest<HTMLElement>('[data-kit]');
    if (kitCard) {
      this.applyKit(kitCard.dataset.kit ?? '');
      return;
    }
    const row = t0.closest<HTMLElement>('.fc-pz-row');
    const act = t0.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (row && !act && t0.closest('[data-apply]')) {
      this.applySaved(row.dataset.key ?? '');
      return;
    }
    if (row && act === 'rename') void this.rename(row.dataset.key ?? '');
    else if (row && act === 'delete') void this.remove(row.dataset.key ?? '');
    else if (act === 'close') this.hide();
    else if (act === 'save') this.saveCurrent();
    else if (act === 'reset') this.resetCurrent();
  };

  private ready(): { id: string; rig: RigInfo } | null {
    const id = this.target();
    const rig = id ? this.rigs.get(id) : null;
    const obj = id ? this.ctx.store.object(id) : undefined;
    if (!id || !rig || !obj) {
      this.ctx.toast(t('Select a character or rigged model first.'), 'info');
      return null;
    }
    if (obj.locked) {
      this.ctx.toast(t('Unlock this object to change its pose.'), 'info');
      return null;
    }
    return { id, rig };
  }

  private applyKit(kitId: string): void {
    const at = this.ready();
    const kitPose = this.ctx.kit.pose(kitId);
    if (!at || !kitPose) return;
    if (at.rig.kind !== 'humanoid') {
      this.ctx.toast(t('Starter poses are made for humanoid characters.'), 'warning');
      return;
    }
    const raw = poseHips(kitId);
    const unit = anchorUnit(at.rig);
    const pose: Pose = { rig: 'humanoid', bones: kitPose.bones };
    if (raw) pose.hips = [(raw[0] / KIT_UNIT) * unit, (raw[1] / KIT_UNIT) * unit, (raw[2] / KIT_UNIT) * unit];
    this.rigs.apply(at.id, pose);
  }

  private applySaved(id: string): void {
    const at = this.ready();
    const saved: SavedPose | undefined = savedPoses().find((p) => p.id === id);
    if (!at || !saved) return;
    const fits = Object.keys(saved.bones).some((k) => at.rig.byKey.has(boneKey(k)));
    if (!fits || (saved.rig === 'humanoid' && at.rig.kind !== 'humanoid')) {
      this.ctx.toast(t('This pose does not match the character\'s skeleton.'), 'warning');
      return;
    }
    this.rigs.apply(at.id, fromSaved(saved, anchorUnit(at.rig)));
  }

  private saveCurrent(): void {
    const at = this.ready();
    if (!at) return;
    const obj = this.ctx.store.object(at.id);
    const result = capturePoseOf(at.rig, obj?.role === 'character');
    if (!result.ok) {
      this.rigs.save(at.id);
      return;
    }
    if (!result.pose) {
      this.ctx.toast(t('Pose the character first, then save the pose.'), 'info');
      return;
    }
    const given = this.name.value.trim();
    const entry = toSaved(given || `${t('Pose')} ${savedPoses().length + 1}`, result.pose, anchorUnit(at.rig));
    if (!addSaved(entry)) this.ctx.toast(t('The pose is kept for this session only.'), 'warning');
    this.name.value = '';
    this.ctx.toast(t('Pose saved.'), 'success', { key: 'pose-saved', ms: 2000 });
  }

  private resetCurrent(): void {
    const at = this.ready();
    if (at) this.rigs.reset(at.id);
  }

  private async rename(id: string): Promise<void> {
    const saved = savedPoses().find((p) => p.id === id);
    if (!saved) return;
    const next = await promptName(t('Rename pose'), saved.name, t('Rename'));
    if (next) renameSaved(id, next);
  }

  private async remove(id: string): Promise<void> {
    const saved = savedPoses().find((p) => p.id === id);
    if (!saved) return;
    if (await confirmAction(t('Delete pose'), `${t('Delete')} "${saved.name}"?`, t('Delete'), true)) removeSaved(id);
  }
}
