import type { EngineOptions, MochiGameEngine } from '../shared';
import { Engine } from './engine';

export function createMochiGameEngine(options?: EngineOptions): MochiGameEngine {
  return new Engine(options);
}
