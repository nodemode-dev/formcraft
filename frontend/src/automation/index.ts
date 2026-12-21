import { startBridge } from './bridge';
import { startCatalogue } from './catalogue';
import { registerBoardTools } from './tools-board';
import { registerCanvasTools } from './tools-canvas';
import { registerCoreTools } from './tools-core';
import { registerEditTools } from './tools-edit';
import { registerSceneTools } from './tools-scene';
import { registerSceneBuildTools } from './tools-scene-build';
import { registerSceneCharacterTools } from './tools-scene-character';
import { registerSceneFigureTools } from './tools-scene-figure';
import { registerSceneOutputTools } from './tools-scene-io';
import { registerSceneTimeTools } from './tools-scene-time';

let running = false;

export function startAutomation(): void {
  if (running) return;
  running = true;
  registerCoreTools();
  registerEditTools();
  registerSceneTools();
  registerSceneBuildTools();
  registerSceneCharacterTools();
  registerSceneFigureTools();
  registerSceneTimeTools();
  registerSceneOutputTools();
  registerCanvasTools();
  registerBoardTools();
  startCatalogue();
  startBridge();
}
