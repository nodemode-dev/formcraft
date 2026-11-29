import { commands, type Command } from '../../../engine/commands';
import { actionOpen, gateFacts, sceneAction } from '../../../engine/scene/actions';
import type { DisplayMode, ObjectDisplay, Overlay, ViewPreset } from '../../../engine/scene/viewport';
import { t } from '../../i18n';
import type { SceneContext } from '../context';

export type CommandParts = Pick<SceneContext, 'store' | 'editor' | 'view'>;

interface Extra {
  enabled?: () => boolean;
  checked?: () => boolean;
}

export function sceneCommand(parts: Pick<CommandParts, 'store' | 'editor'>, id: string, run: () => void, extra: Extra = {}): Command {
  const def = sceneAction(id);
  const command: Command = {
    id,
    label: () => t(def?.label ?? id),
    group: def?.group ?? 'Scene',
    run,
    enabled: () => actionOpen(id, gateFacts(parts.store, parts.editor)) && (extra.enabled ? extra.enabled() : true),
  };
  if (extra.checked) command.checked = extra.checked;
  return command;
}

export function registerOnce(list: readonly Command[]): () => void {
  const fresh = list.filter((c) => !commands.get(c.id));
  return fresh.length ? commands.register(fresh) : () => undefined;
}

export function registerViewCommands(parts: CommandParts): () => void {
  const { store, editor, view } = parts;
  const make = (id: string, run: () => void, extra?: Extra): Command => sceneCommand(parts, id, run, extra);
  return registerOnce([
    make('scene.gizmoMove', () => editor.setGizmoMode('move'), { checked: () => editor.gizmoMode === 'move' }),
    make('scene.gizmoRotate', () => editor.setGizmoMode('rotate'), { checked: () => editor.gizmoMode === 'rotate' }),
    make('scene.gizmoScale', () => editor.setGizmoMode('scale'), { checked: () => editor.gizmoMode === 'scale' }),
    make('scene.toggleSpace', () => editor.toggleSpace(), { checked: () => editor.gizmoSpace === 'local' }),
    make('scene.toggleSnapping', () => editor.toggleSnapping(), { checked: () => editor.snapping }),
    make('scene.grab', () => view.beginGrab(), { enabled: () => view.running && !view.inCameraView && !view.grabbing }),
    make('scene.focus', () => view.focus(), { enabled: () => view.running }),
    make('scene.cameraView', () => view.toggleCameraView(), { checked: () => editor.cameraView }),
    make('scene.stats', () => view.toggleStats(), { checked: () => editor.stats }),
    make('scene.grid', () => editor.toggleGrid(), { checked: () => editor.grid }),
    make('scene.escape', () => editor.escape(store)),
    make('scene.deselect', () => store.select(null)),
    make('scene.selectAll', () => void store.selectAll()),
    make('scene.invertSelection', () => void store.invertSelection()),
    make('scene.alignCamera', () => void view.alignCameraToView(), { enabled: () => view.running && !view.inCameraView }),
    ...registerNavList(parts, make),
  ]);
}

function registerNavList(parts: CommandParts, make: (id: string, run: () => void, extra?: Extra) => Command): Command[] {
  const { store, editor, view } = parts;
  const vp = editor.viewport;
  const free = { enabled: () => view.running && !view.inCameraView };
  const preset = (id: string, name: ViewPreset): Command => make(id, () => void view.viewPreset(name), free);
  const mode = (id: string, m: DisplayMode): Command => make(id, () => void vp.setMode(m), { checked: () => vp.mode === m });
  const overlay = (id: string, o: Overlay): Command => make(id, () => void vp.toggleOverlay(o), { checked: () => vp.overlay(o) });
  const as = (id: string, d: ObjectDisplay): Command =>
    make(id, () => {
      const sel = store.selected;
      if (sel) vp.setObjectDisplay(sel, d);
    }, { checked: () => !!store.selected && vp.objectDisplay(store.selected) === d });
  return [
    make('scene.frameAll', () => void view.frameAll(), free),
    make('scene.viewHome', () => void view.resetView(), free),
    preset('scene.viewFront', 'front'),
    preset('scene.viewBack', 'back'),
    preset('scene.viewLeft', 'left'),
    preset('scene.viewRight', 'right'),
    preset('scene.viewTop', 'top'),
    preset('scene.viewBottom', 'bottom'),
    make('scene.viewOrtho', () => void view.toggleOrtho(), { ...free, checked: () => vp.ortho }),
    make('scene.navHelp', () => view.nav.toggleHelp()),
    make('scene.displayMenu', () => view.nav.toggleDisplay()),
    make('scene.displayWireToggle', () => void vp.toggleWire(), { checked: () => vp.mode === 'wire' }),
    mode('scene.displaySolid', 'solid'),
    mode('scene.displayWire', 'wire'),
    mode('scene.displaySolidWire', 'solid-wire'),
    mode('scene.displayMaterial', 'material'),
    mode('scene.displayBounds', 'bounds'),
    overlay('scene.overlayAxes', 'axes'),
    overlay('scene.overlayLights', 'lights'),
    overlay('scene.overlayCameras', 'cameras'),
    overlay('scene.overlayOutline', 'outline'),
    overlay('scene.overlayBackface', 'backface'),
    as('scene.displayAsInherit', 'inherit'),
    as('scene.displayAsWire', 'wire'),
    as('scene.displayAsBounds', 'bounds'),
    as('scene.displayAsNoRender', 'no-render'),
  ];
}
