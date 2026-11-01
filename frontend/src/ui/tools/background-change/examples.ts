import type { Media } from '../../../io/api';
import { el, q, setClass, setDisabled } from '../../dom';
import { icon } from '../../icons';
import { onLanguage, relabel, t } from '../../i18n';
import { toast } from '../../toasts';
import { importBlob } from '../hidden-import';

export interface Example {
  id: string;
  title: string;
  blurb: string;
  prompt: string;
  clip: string;
  ref: string;
}

export const EXAMPLES: readonly Example[] = [
  {
    id: 'beach',
    title: 'Studio to seaside',
    blurb: 'A figure walks across a grey studio floor and ends up on warm sand.',
    prompt: 'Keep the figure and the walk exactly as filmed. Place the scene on a sunlit beach at golden hour with soft waves behind.',
    clip: 'examples/beach-clip.mp4',
    ref: 'examples/beach-ref.jpg',
  },
  {
    id: 'neon',
    title: 'Day to neon night',
    blurb: 'The same orbiting motion, relit against a purple city skyline.',
    prompt: 'Replace the background with a neon city at night. Light the figure with pink and cyan rim light that matches the skyline.',
    clip: 'examples/neon-clip.mp4',
    ref: 'examples/neon-ref.jpg',
  },
  {
    id: 'forest',
    title: 'Into the forest',
    blurb: 'A jumping figure dropped into layered green hills and pines.',
    prompt: 'Move the action into a quiet pine forest with layered hills and morning haze. Keep the jumps and timing unchanged.',
    clip: 'examples/forest-clip.mp4',
    ref: 'examples/forest-ref.jpg',
  },
  {
    id: 'snow',
    title: 'Snowfield',
    blurb: 'A figure swaying in place, set against pale mountains and falling snow.',
    prompt: 'Set the figure in a snowy mountain valley under a pale blue sky, with light snowfall. Match the cold light on the figure.',
    clip: 'examples/snow-clip.mp4',
    ref: 'examples/snow-ref.jpg',
  },
];

const cache = new Map<string, Promise<{ clip: Media; ref: Media }>>();

async function fetchBlob(path: string): Promise<Blob> {
  const res = await fetch(new URL(path, document.baseURI).toString());
  if (!res.ok) throw new Error(t('The example files could not be loaded.'));
  return res.blob();
}

export function materialise(ex: Example): Promise<{ clip: Media; ref: Media }> {
  let hit = cache.get(ex.id);
  if (!hit) {
    hit = (async () => {
      const [clipBlob, refBlob] = await Promise.all([fetchBlob(ex.clip), fetchBlob(ex.ref)]);
      const clip = await importBlob(new Blob([clipBlob], { type: 'video/mp4' }), `${ex.id}-example.mp4`, { hidden: true });
      const ref = await importBlob(new Blob([refBlob], { type: 'image/jpeg' }), `${ex.id}-example.jpg`, { hidden: true });
      return { clip, ref };
    })();
    cache.set(ex.id, hit);
    hit.catch(() => cache.delete(ex.id));
  }
  return hit;
}

export class ExamplesView {
  readonly el: HTMLElement;
  onUse: (ex: Example, media: { clip: Media; ref: Media }) => void = () => undefined;

  constructor() {
    this.el = el(
      `<div class="fc-vfx-examples"><p class="fc-vfx-lead" data-en="Four ready setups. Each fills the prompt box with a short clip, a reference image and a prompt you can change.">Four ready setups. Each fills the prompt box with a short clip, a reference image and a prompt you can change.</p>` +
        `<div class="fc-vfx-ex-grid" role="list"></div></div>`,
    );
    const grid = q(this.el, '.fc-vfx-ex-grid');
    for (const ex of EXAMPLES) {
      const node = el(
        `<article class="fc-vfx-ex" role="listitem" data-id="${ex.id}">` +
          `<div class="fc-vfx-ex-media"><video class="fc-vfx-ex-clip" muted loop playsinline preload="metadata" src="${ex.clip}#t=0.1" aria-hidden="true"></video>` +
          `<img class="fc-vfx-ex-ref" src="${ex.ref}" alt="" decoding="async" loading="lazy" draggable="false"></div>` +
          `<h3 class="fc-vfx-ex-title" data-en="${ex.title}">${ex.title}</h3>` +
          `<p class="fc-vfx-ex-blurb" data-en="${ex.blurb}">${ex.blurb}</p>` +
          `<p class="fc-vfx-ex-prompt" data-en="${ex.prompt}">${ex.prompt}</p>` +
          `<button class="cv-btn cv-btn-primary fc-vfx-ex-use" type="button">${icon('create', 14)}<span data-en="Use this setup">Use this setup</span></button></article>`,
      );
      const video = q<HTMLVideoElement>(node, '.fc-vfx-ex-clip');
      const play = (): void => void video.play().catch(() => undefined);
      const stop = (): void => {
        video.pause();
        video.currentTime = 0.1;
      };
      node.addEventListener('pointerenter', play);
      node.addEventListener('pointerleave', stop);
      node.addEventListener('focusin', play);
      node.addEventListener('focusout', stop);
      const use = q<HTMLButtonElement>(node, '.fc-vfx-ex-use');
      use.addEventListener('click', () => {
        setDisabled(use, true);
        setClass(node, 'is-loading', true);
        materialise(ex)
          .then((media) => this.onUse(ex, media))
          .catch((err: unknown) => toast(err instanceof Error && err.message ? err.message : t('The example could not be loaded.'), 'error', { key: 'vfx-example' }))
          .finally(() => {
            setDisabled(use, false);
            setClass(node, 'is-loading', false);
          });
      });
      grid.append(node);
    }
    relabel(this.el);
    onLanguage(() => relabel(this.el));
  }
}
