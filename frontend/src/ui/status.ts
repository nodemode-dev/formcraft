import '../styles/status.css';
import type { ShellMounts } from '../app';
import { commands } from '../engine/commands';
import { jobs } from '../engine/jobs';
import { studios } from '../engine/studios';
import { health } from '../io/api';
import { onConnection, onHello, type ConnectionState } from '../io/events';
import { mountOnce, q, setAttr, setClass, setStyleVar, setText, setTitle } from './dom';
import { onLanguage, t, tn } from './i18n';
import { icon } from './icons';
import { JobsList, tally, type Tally } from './jobs-list';

const SHOW_MS = 300;
const HOLD_MS = 250;
const OFFLINE_MS = 800;
const GPU_WAIT_MS = 3000;

type EngineView = 'idle' | 'connecting' | 'open' | 'offline';
type GpuMode = 'WebGPU' | 'WebGL2' | 'none';

class Latch {
  private on = false;
  private shownAt = 0;
  private showTimer = 0;
  private hideTimer = 0;

  constructor(private readonly show: () => void, private readonly hide: () => void) {}

  get shown(): boolean {
    return this.on;
  }

  set(want: boolean): void {
    if (want) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = 0;
      if (this.on || this.showTimer) return;
      this.showTimer = window.setTimeout(() => {
        this.showTimer = 0;
        this.on = true;
        this.shownAt = performance.now();
        this.show();
      }, SHOW_MS);
      return;
    }
    window.clearTimeout(this.showTimer);
    this.showTimer = 0;
    if (!this.on || this.hideTimer) return;
    this.hideTimer = window.setTimeout(() => {
      this.hideTimer = 0;
      this.on = false;
      this.hide();
    }, Math.max(0, HOLD_MS - (performance.now() - this.shownAt)));
  }
}

function afterReveal(run: () => void): void {
  const go = (): void => {
    const idle = (window as unknown as { requestIdleCallback?: (fn: () => void, opts: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(run, { timeout: 2000 });
    else window.setTimeout(run, 300);
  };
  if (document.body.classList.contains('app-ready')) {
    go();
    return;
  }
  const watch = new MutationObserver(() => {
    if (!document.body.classList.contains('app-ready')) return;
    watch.disconnect();
    go();
  });
  watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

async function hasWebGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    if (!gpu) return false;
    const found = await Promise.race([gpu.requestAdapter(), new Promise<null>((resolve) => window.setTimeout(() => resolve(null), GPU_WAIT_MS))]);
    return !!found;
  } catch {
    return false;
  }
}

function hasWebGl2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.width = 0;
    canvas.height = 0;
    return true;
  } catch {
    return false;
  }
}

async function detectGpu(): Promise<GpuMode> {
  if (await hasWebGpu()) return 'WebGPU';
  return hasWebGl2() ? 'WebGL2' : 'none';
}

const HTML =
  '<span class="cv-st-where"></span>' +
  '<span class="cv-st-hint"></span>' +
  '<span class="cv-st-engine" role="status" data-state="idle"><i class="cv-st-dot"></i><span class="cv-st-engine-text"></span></span>' +
  '<span class="cv-st-gpu"></span>' +
  '<span class="cv-st-jobs"><span class="cv-st-sum" role="status"></span>' +
  `<span class="cv-st-busy">${icon('loading', 12)}<span class="cv-st-busy-text" data-en="Working">Working</span>` +
  '<span class="cv-bar cv-st-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Working"><i></i><b></b></span>' +
  '<span class="cv-st-pct"></span></span></span>' +
  `<button class="cv-st-jobs-btn" type="button" aria-haspopup="dialog" aria-expanded="false">${icon('viewList', 14)}<span class="cv-st-badge"></span></button>`;

let mounted: { setHint(text: string): void; toggleJobs(): void } | null = null;

export function mountStatusBar(m: ShellMounts): { setHint(text: string): void; toggleJobs(): void } {
  if (mounted) return mounted;
  mountOnce(m.status, HTML);
  const root = m.status;
  const where = q(root, '.cv-st-where');
  const hint = q(root, '.cv-st-hint');
  const engine = q(root, '.cv-st-engine');
  const engineText = q(root, '.cv-st-engine-text');
  const gpu = q(root, '.cv-st-gpu');
  const sum = q(root, '.cv-st-sum');
  const busy = q(root, '.cv-st-busy');
  const busyText = q(root, '.cv-st-busy-text');
  const bar = q(root, '.cv-st-bar');
  const pct = q(root, '.cv-st-pct');
  const button = q<HTMLButtonElement>(root, '.cv-st-jobs-btn');
  const badge = q(root, '.cv-st-badge');

  let hintText = '';
  let view: EngineView = 'idle';
  let conn: ConnectionState = 'closed';
  let version = '';
  let offlineTimer = 0;
  let gpuMode: GpuMode | null = null;
  let frame = 0;
  let waiting = false;
  let last: Tally = tally([]);

  const list = new JobsList(button, [busy], (open) => {
    setClass(button, 'is-open', open);
    setAttr(button, 'aria-expanded', open ? 'true' : 'false');
    commands.refresh();
  });

  const latch = new Latch(
    () => {
      busy.classList.add('is-shown');
      schedule();
    },
    () => {
      busy.classList.remove('is-shown');
      schedule();
    },
  );

  const paintWhere = (): void => {
    const s = studios.get(studios.active);
    const parent = s?.parent ? studios.get(s.parent) : undefined;
    const text = !s ? '' : parent ? `${t(parent.label)} · ${t(s.label)}` : t(s.label);
    setText(where, text);
    setTitle(where, text);
  };

  const paintHint = (): void => {
    setText(hint, hintText);
    setTitle(hint, hintText);
  };

  const paintEngine = (): void => {
    let text = '';
    let tip = '';
    if (view === 'open') {
      text = version ? `${t('Engine')} ${version}` : t('Engine');
      tip = t('The engine is running and connected.');
    } else if (view === 'offline') {
      text = t('Engine offline');
      tip = t('The engine is not answering, so jobs and the library wait for it. formcraft keeps trying to reconnect.');
    } else if (view === 'connecting') {
      text = t('Engine connecting');
      tip = t('Connecting to the engine.');
    }
    setAttr(engine, 'data-state', view);
    setText(engineText, text);
    setTitle(engine, tip);
  };

  const paintGpu = (): void => {
    if (!gpuMode) {
      setText(gpu, '');
      setTitle(gpu, '');
      return;
    }
    setText(gpu, `${t('GPU')}: ${gpuMode === 'none' ? t('none') : gpuMode}`);
    setTitle(
      gpu,
      gpuMode === 'WebGPU'
        ? t('Graphics for the 3D stage: WebGPU is available.')
        : gpuMode === 'WebGL2'
          ? t('WebGPU is not available here, so the 3D stage uses WebGL2.')
          : t('Neither WebGPU nor WebGL2 is available, so the 3D stage cannot draw.'),
    );
  };

  const paintBusy = (s: Tally): void => {
    const wait = s.running === 0;
    const known = s.value !== null;
    setClass(bar, 'is-indeterminate', !wait && !known);
    if (known) {
      const v = Math.min(1, Math.max(0, s.value ?? 0));
      const n = Math.round(v * 100);
      setStyleVar(bar, '--p', String(Math.round(v * 1000) / 1000));
      setAttr(bar, 'aria-valuenow', String(n));
      setText(pct, `${n}%`);
    } else {
      setStyleVar(bar, '--p', '0');
      setAttr(bar, 'aria-valuenow', null);
      setText(pct, '');
    }
    const names = jobs.running().slice(0, 3).map((j) => j.title || j.kind).join(', ');
    setTitle(busy, names ? `${names}. ${t('Click to show the jobs.')}` : t('Click to show the jobs.'));
  };

  const paintSummary = (s: Tally): void => {
    const live = s.running + s.queued;
    let text: string | null = null;
    let failed = false;
    const paused = live > 0 && view === 'offline';
    if (paused) {
      text = t('Waiting for the engine');
    } else if (live > 0) {
      if (latch.shown) {
        const parts: string[] = [];
        if (s.running > 0) parts.push(tn(s.running, '{n} running', '{n} running'));
        if (s.queued > 0) parts.push(tn(s.queued, '{n} queued', '{n} queued'));
        text = parts.join(' · ');
      } else if (waiting) {
        text = '';
      }
    } else if (!latch.shown) {
      failed = s.failed > 0;
      text = failed ? tn(s.failed, '{n} failed', '{n} failed') : '';
    }
    waiting = paused;
    if (text === null) return;
    setText(sum, text);
    setTitle(sum, text);
    setClass(sum, 'is-failed', failed);
  };

  const paintBadge = (s: Tally): void => {
    const live = s.running + s.queued > 0;
    setText(badge, s.total ? (s.total > 99 ? '99+' : String(s.total)) : '');
    setClass(badge, 'has-count', s.total > 0);
    setClass(badge, 'has-active', live);
    setClass(badge, 'has-failed', s.failed > 0);
    const label = s.total
      ? `${t('Jobs')}: ${s.total}${s.failed ? `, ${tn(s.failed, '{n} failed', '{n} failed')}` : ''}`
      : t('Jobs');
    setAttr(button, 'aria-label', label);
    setTitle(button, label);
  };

  const paintJobs = (): void => {
    last = tally(jobs.list());
    const live = last.running + last.queued > 0;
    const working = live && view !== 'offline';
    latch.set(working);
    if (working && latch.shown) paintBusy(last);
    paintSummary(last);
    paintBadge(last);
  };

  function schedule(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      paintJobs();
    });
  }

  const setVersion = (next: string): void => {
    if (!next || next === version) return;
    version = next;
    if (conn === 'open') {
      view = 'open';
      paintEngine();
    }
  };

  const onState = (state: ConnectionState): void => {
    conn = state;
    window.clearTimeout(offlineTimer);
    offlineTimer = 0;
    if (state === 'open') {
      list.setOffline(false);
      if (version) {
        view = 'open';
        paintEngine();
      }
      schedule();
      void health()
        .then((h) => setVersion(h.version))
        .catch(() => undefined);
      return;
    }
    offlineTimer = window.setTimeout(() => {
      offlineTimer = 0;
      view = state === 'connecting' ? 'connecting' : 'offline';
      paintEngine();
      list.setOffline(view === 'offline');
      schedule();
    }, OFFLINE_MS);
  };

  paintWhere();
  paintHint();
  paintEngine();
  paintGpu();
  paintJobs();

  studios.on('active', paintWhere);
  jobs.on('change', schedule);
  jobs.on('sync', schedule);
  onHello((h) => setVersion(h.version));
  onConnection(onState);
  afterReveal(() => {
    void detectGpu().then((mode) => {
      gpuMode = mode;
      paintGpu();
    });
  });

  busy.addEventListener('click', () => list.toggle());
  button.addEventListener('click', () => list.toggle());

  onLanguage(() => {
    paintWhere();
    paintEngine();
    paintGpu();
    setText(busyText, t('Working'));
    setAttr(bar, 'aria-label', t('Working'));
    if (last.running + last.queued > 0 && latch.shown && view !== 'offline') paintBusy(last);
    paintSummary(last);
    paintBadge(last);
  });

  if (!commands.get('jobs-toggle')) {
    commands.register({ id: 'jobs-toggle', label: 'Jobs', group: 'Window', checked: () => list.isOpen, run: () => list.toggle() });
  }

  mounted = {
    setHint(text: string): void {
      if (text === hintText) return;
      hintText = text;
      paintHint();
    },
    toggleJobs(): void {
      list.toggle();
    },
  };
  return mounted;
}
