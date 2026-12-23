import { Game } from './core/game'; import { mountUI } from './ui/ui'; import { createAudio } from './audio/audio'; import type { StageId } from './core/types';
const w = window as any, q = new URLSearchParams(location.search), canvas = document.getElementById('gl') as HTMLCanvasElement;
function boot() {
  const game = new Game(canvas); w.__game = game; if (q.get('q')) game.setQuality(q.get('q') as any); if (!q.has('mute')) game.audio = createAudio(); mountUI(document.getElementById('ui')!, game); game.start();
  // direct stage start, used by tools/shot.mjs (sets __ready / __error)
  const s = q.get('stage') as StageId | null; if (s) void game.loadStage(s).then(() => { w.__ready = true; }).catch(e => { console.error(e); w.__error = String(e?.stack ?? e); });
}
try { boot(); } catch (e) { console.error(e); w.__error = String((e as Error)?.stack ?? e); const d = document.createElement('div'); d.className = 'fatal'; d.setAttribute('role', 'alert'); d.textContent = 'Photography Master could not start. It needs a browser with WebGL 2 and hardware acceleration switched on.'; document.body.append(d); }
