import type { SceneObject } from '../../../engine/scene/types';
import { el, q, setDisabled, setHidden, setHtml, setText, setValue, escapeHtml } from '../../dom';
import { t } from '../../i18n';
import { attachToBone, detach, holderOf, type AttachResult } from '../hand';
import { boneChoices, boneTitle } from '../rig/bones';
import type { Section, SectionHost } from './sections';

const WHY: Record<Exclude<AttachResult, 'done'>, string> = {
  'not-ready': 'Wait for the model to finish loading.',
  'no-bone': 'That character has no such bone.',
  'inside-itself': 'An object cannot be attached to something it carries.',
};

export function attachSection(host: SectionHost): Section {
  const root = el(
    '<div class="fc-sp-stack fc-fig">' +
      `<div class="fc-sp-line"><span class="fc-sp-gl" data-en="Attached to">${t('Attached to')}</span><span class="fc-sp-value fc-fig-state"></span></div>` +
      '<div class="fc-sp-pair">' +
      `<div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Character">${t('Character')}</span><select class="fc-select" data-k="who" aria-label="${t('Character')}"></select></div>` +
      `<div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Bone">${t('Bone')}</span><select class="fc-select" data-k="bone" aria-label="${t('Bone')}"></select></div>` +
      '</div><div class="fc-sp-pair">' +
      `<button type="button" class="fc-sp-btn" data-k="attach" data-en="Attach" title="${t('Follow the bone from where the object is now')}">${t('Attach')}</button>` +
      `<button type="button" class="fc-sp-btn" data-k="detach" data-en="Detach">${t('Detach')}</button>` +
      '</div></div>',
  );
  const state = q(root, '.fc-fig-state');
  const who = q<HTMLSelectElement>(root, '[data-k="who"]');
  const bone = q<HTMLSelectElement>(root, '[data-k="bone"]');
  const attach = q<HTMLButtonElement>(root, '[data-k="attach"]');
  const off = q<HTMLButtonElement>(root, '[data-k="detach"]');
  const { ctx } = host;
  let wantWho = '';
  let wantBone = '';
  let forId = '';

  who.addEventListener('change', () => {
    wantWho = who.value;
    const o = host.object();
    if (o) refresh(o);
  });
  bone.addEventListener('change', () => {
    wantBone = bone.value;
  });
  attach.addEventListener('click', () => {
    const o = host.object();
    if (!o) return;
    host.run.close();
    void attachToBone(ctx, o.id, who.value, bone.value).then((done) => {
      if (done !== 'done') ctx.toast(t(WHY[done]), 'warning', { key: 'scene-attach' });
    });
  });
  off.addEventListener('click', () => {
    const o = host.object();
    if (!o) return;
    host.run.close();
    detach(ctx, o.id);
  });

  function refresh(o: Readonly<SceneObject>): void {
    const rigged = ctx.store.doc.objects.filter((x) => x.id !== o.id && x.kind === 'model' && !!ctx.view.builtFor(x.id)?.skinned);
    const held = holderOf(o);
    const none = !rigged.length && !held;
    setHidden(root, none);
    if (none) return;
    if (forId !== o.id) {
      forId = o.id;
      wantWho = held?.of ?? '';
      wantBone = held?.bone ?? '';
    }
    const of = rigged.find((x) => x.id === wantWho) ?? rigged.find((x) => x.role === 'character') ?? rigged[0];
    setHtml(who, rigged.map((x) => `<option value="${x.id}">${escapeHtml(x.name)}</option>`).join(''), rigged.map((x) => `${x.id}:${x.name}`).join('|') || 'none');
    if (of) who.value = of.id;
    const info = of ? ctx.view.builtFor(of.id)?.skinned : null;
    const choices = info ? boneChoices(info) : [];
    setHtml(bone, choices.map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.label)}</option>`).join(''), choices.map((c) => c.name).join('|') || 'none');
    const pick = choices.find((c) => c.name === wantBone)?.name ?? choices.find((c) => c.name === 'RightHand')?.name ?? choices[0]?.name ?? '';
    setValue(bone, pick);
    setText(state, held ? `${ctx.store.object(held.of)?.name ?? t('Missing character')} · ${boneTitle(held.bone)}` : t('Nothing'));
    setDisabled(who, o.locked || !rigged.length);
    setDisabled(bone, o.locked || !choices.length);
    setDisabled(attach, o.locked || !choices.length);
    setDisabled(off, o.locked || !held);
  }

  return { el: root, kinds: ['shape', 'light', 'image', 'video', 'model', 'splat', 'group'], refresh };
}
