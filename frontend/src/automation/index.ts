import { startBridge } from './bridge';
import { startCatalogue } from './catalogue';
import { registerBoardTools } from './tools-board';
import { registerCanvasTools } from './tools-canvas';
import { registerCoreTools } from './tools-core';
import { registerEditTools } from './tools-edit';
import { registerSceneTools } from './tools-scene';

let running = false;

export function startAutomation(): void {
  if (running) return;
  running = true;
  registerCoreTools();
  registerEditTools();
  registerSceneTools();
  registerCanvasTools();
  registerBoardTools();
  startCatalogue();
  startBridge();
}
