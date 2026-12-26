import '../../../styles/storyboard.css';
import { commands, type Command } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { studios } from '../../../engine/studios';
import { ApiError, getSettings, type Media } from '../../../io/api';
import { bridge } from '../../android';
import { promptName } from '../../dialogs';
import { el, setClass } from '../../dom';
import { onLanguage, t } from '../../i18n';
import { importMediaFiles } from '../../importer';
import { openLibraryPicker } from '../../library/library-modal';
import { inDesktop } from '../../prefs';
import { openProject, registerProjectOpener, takePendingProject } from '../../projects';
import { pickSavePath } from '../../save-media';
import { toast } from '../../toasts';
import { Bar } from './bar';
import { Editor } from './editor';
import { Filmstrip } from './filmstrip';
import { OpenDialog } from './open-dialog';
import { Pictures } from './pictures';
import { DEFAULT_NAME, Session, readLast } from './session';
import { Stage } from './stage';
import { Store } from './store';
import { Timeline } from './timeline';
import { TRANSPORT_IDS, Transport } from './transport';

const TOOL = 'storyboard';
const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

const reason = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : fallback);
const homeOpen = (): boolean => document.querySelector('.cv-home:not([hidden])') !== null;
const fileSafe = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80) || 'storyboard';

class Storyboard {
  readonly root: HTMLElement;
  private readonly store = new Store();
  private readonly pictures = new Pictures();
  private readonly session = new Session(this.store);
  private readonly bar: Bar;
  private readonly editor: Editor;
  private readonly stage: Stage;
  private readonly film: Filmstrip;
  private readonly line: Timeline;
  private readonly transport: Transport;
  private readonly picker: HTMLInputElement;
  private openDialog: OpenDialog | null = null;
  private loaded = false;
  private opening: string | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor() {
    this.root = el('<div class="fc-sb is-loading"></div>');
    this.bar = new Bar(this.session, {
      rename: () => void this.rename(),
      create: () => void this.create(),
      open: () => void this.chooseProject(),
      exportFile: () => void this.exportFile(),
    });
    this.stage = new Stage(
      this.store,
      this.pictures,
      { add: () => this.addShot(), file: () => this.pickFile(), library: () => void this.pickLibrary(), sketch: () => void this.stage.startSketch() },
      () => this.session.save(),
    );
    this.editor = new Editor(this.store, {
      file: () => this.pickFile(),
      library: () => void this.pickLibrary(),
      sketch: () => void this.stage.startSketch(),
      clearImage: () => void this.clearImage(),
      remove: () => this.removeShot(),
    });
    this.film = new Filmstrip(this.store, this.pictures, { add: () => this.addShot(), remove: () => this.removeShot(), nudge: (d) => this.nudge(d) });
    this.line = new Timeline(this.store, this.pictures);
    this.transport = new Transport(this.store);
    this.picker = this.fileInput('image/*', (files) => void this.useFile(files[0]));
    this.root.append(this.bar.el, this.editor.el, this.stage.el, this.film.el, this.line.el, this.transport.el, this.picker);
    this.session.guard = () => this.stage.pad.flush();
    this.root.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement && (e.target.type === 'range' || e.target.type === 'color') && NAV_KEYS.has(e.key)) e.stopPropagation();
    });
    this.registerCommands();
    registerProjectOpener(TOOL, (project) => this.show(project.id));
    studios.on('active', (id, previous) => {
      if (previous === TOOL && id !== TOOL) this.leave();
      if (id === TOOL) void this.ensureLoaded();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      this.store.pause();
      void this.session.settle();
    });
    onLanguage(() => commands.refresh());
    if (studios.active === TOOL) void this.ensureLoaded();
    else if (!readLast()) this.settleLoading();
  }

  private fileInput(accept: string, take: (files: File[]) => void): HTMLInputElement {
    const input = el<HTMLInputElement>(`<input type="file" accept="${accept}" hidden tabindex="-1" aria-hidden="true">`);
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      input.value = '';
      if (files.length) take(files);
    });
    return input;
  }

  private settleLoading(): void {
    this.loaded = true;
    setClass(this.root, 'is-loading', false);
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const waiting = takePendingProject(TOOL);
    const target = waiting?.id ?? readLast();
    if (!target) {
      setClass(this.root, 'is-loading', false);
      return;
    }
    await this.openId(target, !waiting);
  }

  private async show(id: string): Promise<void> {
    if (id === this.opening || id === this.session.id) return;
    await this.openId(id);
  }

  async openId(id: string, quiet = false): Promise<void> {
    this.loaded = true;
    this.opening = id;
    const run = this.queue.then(async () => {
      try {
        this.stage.pad.end().catch(() => undefined);
        await this.session.load(id);
      } catch (err) {
        if (!quiet) toast(reason(err, t('That storyboard could not be opened.')), 'error', { key: 'sb-open-failed' });
        else if (err instanceof ApiError && err.status === 404) await this.session.startNew();
      } finally {
        if (this.opening === id) this.opening = null;
        setClass(this.root, 'is-loading', false);
      }
    });
    this.queue = run.catch(() => undefined);
    await run;
  }

  async create(): Promise<void> {
    this.loaded = true;
    this.stage.pad.end().catch(() => undefined);
    await this.session.startNew();
    setClass(this.root, 'is-loading', false);
  }

  private leave(): void {
    this.store.pause();
    void this.stage.pad.end().catch(() => undefined);
    void this.session.settle();
  }

  private addShot(): void {
    if (!this.store.addShot()) toast(t('A storyboard holds up to 500 shots.'), 'warning', { key: 'sb-limit' });
  }

  private removeShot(): void {
    const id = this.store.selectedId;
    if (!id) return;
    const gone = this.store.deleteShot(id);
    if (!gone) return;
    toast(t('Shot removed.'), 'info', { key: 'sb-removed', actions: [{ label: t('Undo'), run: () => this.store.restoreShot(gone.shot, gone.index) }] });
  }

  private nudge(direction: -1 | 1): void {
    const at = this.store.index;
    const to = at + direction;
    if (at < 0 || to < 0 || to >= this.store.shots.length) return;
    this.store.moveShot(at, to);
  }

  private async clearImage(): Promise<void> {
    const id = this.store.selectedId;
    if (!id) return;
    await this.stage.stopSketch();
    this.store.setImage(id, null);
  }

  private pickFile(): void {
    if (!this.store.selectedId) return;
    this.picker.click();
  }

  private async useFile(file: File | undefined): Promise<void> {
    const id = this.store.selectedId;
    if (!file || !id) return;
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) {
      toast(t('Choose an image file.'), 'warning', { key: 'sb-not-image' });
      return;
    }
    const items = await importMediaFiles([file]);
    await this.apply(id, items[0]);
  }

  private async pickLibrary(): Promise<void> {
    const id = this.store.selectedId;
    if (!id) return;
    const picked = await openLibraryPicker({ kinds: ['image'], max: 1, title: t('Choose a picture') });
    await this.apply(id, picked[0]);
  }

  private async apply(shotId: string, media: Media | undefined): Promise<void> {
    if (!media) return;
    if (this.stage.pad.shotId === shotId) await this.stage.stopSketch();
    if (this.store.shots.some((s) => s.id === shotId)) this.store.setImage(shotId, media.id);
  }

  private async rename(): Promise<void> {
    const next = await promptName(t('Rename storyboard'), this.session.name, t('Rename'));
    if (next) this.session.rename(next);
  }

  private async chooseProject(): Promise<void> {
    this.openDialog ??= new OpenDialog({
      list: async () => (await this.session.recent()).projects,
      open: (id) => void this.openId(id),
      importFile: () => void openProject(),
    });
    await this.openDialog.show();
  }

  private async exportFile(): Promise<void> {
    this.bar.busy(true);
    try {
      let path: string | null = null;
      const settings = await getSettings().catch(() => null);
      if (settings?.askLocation === true && inDesktop()) {
        path = await pickSavePath(t('Export storyboard'), `${fileSafe(this.session.name || DEFAULT_NAME)}.fcrft`);
        if (!path) return;
      }
      const written = await this.session.exportTo(path);
      if (!written) return;
      toast(bridge() ? t('Saved "{name}".').replace('{name}', () => written) : t('Exported to {path}').replace('{path}', written), 'success', { key: 'sb-export' });
    } catch (err) {
      toast(reason(err, t('The storyboard could not be exported.')), 'error', { key: 'sb-export' });
    } finally {
      this.bar.busy(false);
    }
  }

  private registerCommands(): void {
    const live = (): boolean => studios.active === TOOL && !homeOpen();
    const ready = (): boolean => live() && this.store.shots.length > 0;
    const list: Command[] = [
      { id: TRANSPORT_IDS.play, label: () => (this.store.playing ? 'Pause storyboard' : 'Play storyboard'), group: 'Storyboard', keys: ['Space'], enabled: ready, run: () => this.store.toggle() },
      { id: TRANSPORT_IDS.previous, label: 'Previous shot', group: 'Storyboard', keys: ['ArrowLeft'], enabled: ready, run: () => this.store.previous() },
      { id: TRANSPORT_IDS.next, label: 'Next shot', group: 'Storyboard', keys: ['ArrowRight'], enabled: ready, run: () => this.store.next() },
      { id: TRANSPORT_IDS.start, label: 'Jump to the start of the storyboard', group: 'Storyboard', keys: ['Home'], enabled: ready, run: () => this.store.toStart() },
      { id: TRANSPORT_IDS.end, label: 'Jump to the end of the storyboard', group: 'Storyboard', keys: ['End'], enabled: ready, run: () => this.store.toEnd() },
    ];
    const fresh = list.filter((c) => !commands.get(c.id));
    if (!fresh.length) return;
    commands.register(fresh);
    shortcuts.adopt(fresh);
  }
}

let mounted = false;

export function mountStoryboard(host: HTMLElement): void {
  if (mounted) return;
  mounted = true;
  host.replaceChildren(new Storyboard().root);
}
