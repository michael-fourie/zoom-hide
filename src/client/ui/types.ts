import type { LobbySummary, RoomState, Settings } from '../../shared/protocol';
import type { BrushKind, PoseInfo } from '../character/types';

/** Everything the hider's paint/pose panel edits. */
export interface HiderTools {
  mode: 'place' | 'paint' | 'look';
  brush: { kind: BrushKind; color: string /* css hex, display colour */; size: number /*0..1*/; opacity: number };
  eyedropper: boolean; // next tap on the scene samples a colour
  pose: number; spin: number /*deg*/; tilt: number /*deg*/; roll: number /*deg*/; scale: number; gloss: number; glow: number;
}

/** Calls from the UI into the game. */
export interface UIHandlers {
  onHost(opts: { name: string; title: string; settings: Partial<Settings> }): void;
  onJoin(code: string, name: string): void;
  onRefreshLobbies(): void;
  onLeave(): void;
  onSettings(patch: Partial<Settings>): void;
  onNextSeeker(id: string | null): void;
  onKick(id: string): void;
  onStart(): void;
  onChat(text: string): void;
  onTools(patch: Partial<HiderTools>): void;
  onUndo(): void;
  onClearPaint(): void;
  onReady(ready: boolean): void;
  onDive(level: number): void; // ladder click
  onScan(): void;
  onSpectate(id: string | null): void; // follow a searcher, or free camera
  onMute(muted: boolean): void;
  onQuality(q: 0 | 1 | 2): void; // reloads
  onPractice(): void; // solo sandbox: explore, pose and paint with no lobby
  /** Host sends everyone back to the lobby (C2S 'endGame'). The buttons only appear when this is provided. */
  onEndGame?(): void;
}

export interface HudFrame {
  z: number; // continuous zoom, 0..10.8
  level: number;
  canDive: boolean; // portal is under the focus
  remainingMs: number | null;
  scanReadyInMs: number; // 0 = ready
}

/** Calls from the game into the UI. */
export interface UI {
  setLoading(progress: number /*0..1*/, label: string): void; // 1 hides it
  showHome(prefillCode?: string): void;
  setLobbies(list: LobbySummary[] | null /*null = could not load*/): void;
  setConnection(s: 'online' | 'reconnecting' | 'offline'): void;
  /** Re-render for a new room state. mode 'practice' passes state = null. */
  setRoom(state: RoomState | null, you: string | null, practice?: boolean): void;
  setTools(t: HiderTools): void;
  /** Called every animation frame; must be cheap (no layout thrash). */
  setHud(f: HudFrame): void;
  toast(text: string, kind?: 'info' | 'good' | 'bad'): void;
  addChat(name: string, hue: number, text: string): void;
  tagFeedback(hit: boolean, text: string): void;
  scanResult(level: number, count: number): void;
  roundSummary(o: { winner: 'seeker' | 'hiders'; reason: string; gains: Record<string, number>; state: RoomState }): void;
  /** Level the local hider's body is on (null = not placed yet). Marks the ladder and gates "I'm hidden". Optional to call. */
  setMyBody(level: number | null): void;
}

export interface UIOptions {
  /** Pose picker entries, in Body.pose order. Defaults to POSES from client/character. */
  poses?: readonly PoseInfo[];
  /** Quality actually in use, for the settings menu when none is saved. */
  quality?: 0 | 1 | 2;
}
