import type { ToolMount } from './canvas';

export type ToolId = 'ik' | 'segmentation' | 'trajectory' | 'nn';

/** Each tool is its own chunk; only fetched when the visitor opens it. */
export const toolLoaders: Record<string, () => Promise<{ default: ToolMount }>> = {
  ik: () => import('./ik'),
  segmentation: () => import('./segmentation'),
  trajectory: () => import('./trajectory'),
  nn: () => import('./nn'),
};

export function isToolId(id: string): id is ToolId {
  return Object.prototype.hasOwnProperty.call(toolLoaders, id);
}
