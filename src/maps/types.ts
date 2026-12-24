/** Everything a map needs to say about itself. Movement and cameras never
 *  mention a specific map, so a new one is only a new data file. */
export type Mat = 'plaster' | 'stone' | 'timber' | 'roof' | 'ground' | 'wood' | 'vine'
  /** The new look, street by street. */
  | 'concrete' | 'slab' | 'steel' | 'slate' | 'edge';
export type Side = 'n' | 's' | 'e' | 'w';

export interface BoxDef {
  /** Middle of the base, in metres. +x is east, +z is south, +y is up. */
  at: [number, number, number];
  size: [number, number, number];
  mat: Mat;
  /** Degrees around the vertical axis. */
  yaw?: number;
  /** The player cannot climb this. */
  noGrab?: boolean;
  /** Collides but is not drawn. */
  hidden?: boolean;
  /** Draw only this side, as folded concrete or as the gate. */
  face?: { side: Side; kind: 'wall' | 'gate' };
}

export interface HouseDef {
  id: string;
  x: [number, number];
  z: [number, number];
  /** Height of the roof edge. */
  h: number;
  /** Direction the ridge runs, or a flat roof. */
  roof: 'x' | 'z' | 'flat';
  pitch?: number;
  overhang?: number;
  wall?: Mat;
  /** Folded concrete and thin white light instead of plaster and timber. */
  brutal?: boolean;
}

/** A ladder or a wall of vines on the side of a house. */
export interface ClimbDef {
  house: string;
  side: Side;
  /** x or z position along that side. */
  at: number;
  kind: 'ladder' | 'vine';
  width?: number;
  /** Top of the climb; defaults to the roof edge. */
  top?: number;
}

/** A narrow beam on a wall that hands can hold. */
export interface TrimDef { house: string; side: Side; y: number; from?: number; to?: number }

export interface StairDef { x: [number, number]; z: [number, number]; h: number; up: Side }

export interface MapDef {
  id: string;
  name: string;
  spawn: { at: [number, number, number]; yaw: number };
  /** Half-width of the walled area. */
  extent: number;
  sky: { top: string; horizon: string; fog: string; fogDensity: number; sun: string; sunDir: [number, number, number] };
  boxes: BoxDef[];
  houses: HouseDef[];
  climbs: ClimbDef[];
  trims: TrimDef[];
  stairs: StairDef[];
  /** Paving laid over the ground, and lines of light set into it: x0, z0, x1, z1. */
  paving?: [number, number, number, number][];
  lines?: [number, number, number, number][];
}
