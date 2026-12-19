export const VISUAL_LIMITS: Record<string,number>;
export const PATTERNS: string[];
export const PARTICLE_CORNERS: number[][];
export const PARTICLE_FACES: number[][];
export function newGearVisuals(): any;
export function newTexture(partId:string): any;
export function newParticles(partId:string): any;
export function newModelTrack(partId:string): any;
export function validateGearVisuals(input: any): any;
export function visualLayers(input:any): Array<{type:string;layer:any}>;
export function gradient(colours:string[],time:number):number[];
export function rotate(vertex:number[],angles:number[]):number[];
export function sampleModelTrack(track:any,time:number):any;
export function moveVertex(vertex:number[],track:any,time:number):number[];
export function sampleParticles(row:any,time:number):any[];
export function renderTexture(row:any,size:number,time:number,source?:any):Uint8Array;
export function basisPoint(point:number[],origin:number[],basis:number[][]):number[];
export function unbasisPoint(point:number[],origin:number[],basis:number[][]):number[];
export function rgbHsl(colour:number[]):number;
export function sampleVisualGeometry(vertices:number[][],alpha:any,colours:any,compiled:any,time:number):void;

export type GearAlignment = {sequenceId:number;variant:string;pivot:number[];position:number[];rotation:number[]};
export type GearPoseFrame = {origin:number[];basis:number[][]};
export function newGearAlignment(sequenceId:number,variant:string,pivot?:number[]):GearAlignment;
export function validateGearAlignments(input?:any):GearAlignment[];
export function rigidMarkers(vertices:number[][],indices:number[]):number[];
export function rigidPoseFrame(from:number[][],to:number[][],indices?:number[]):GearPoseFrame|null;
export function applyAnimationAlignment(vertices:number[][],indices:number[],alignment:GearAlignment|undefined,frame:GearPoseFrame|null):number[][];

export function turnGearAlignment(rotation:number[],axis:number,degrees:number):number[];

export function visualSpacePoint(row:any,point:number[]):number[];
export function visualSpaceLocal(row:any,point:number[]):number[];
