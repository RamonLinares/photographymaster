import type { Game } from '../core/game';
/** STUB: replaced by the UI agent */
export function mountUI(_root: HTMLElement, game: Game) { if (!new URLSearchParams(location.search).has('stage')) void game.loadStage('street'); }
