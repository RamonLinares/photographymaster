import type { PhotoMeta, PhotoScore } from '../core/types';
/** STUB: replaced by the scoring agent */
export function scorePhoto(m: PhotoMeta): PhotoScore { const h = m.hits[0]; const t = h ? Math.max(0, 90 - Math.abs(m.exposureError) * 20 - Math.min(40, h.cocPx * 4)) : 20; return { total: Math.round(t), stars: Math.round(t / 20), parts: [], headline: h ? h.label : 'No clear subject', critique: '', badges: [], missions: [] }; }
