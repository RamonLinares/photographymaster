/** Match-worn look for the footballers, layered over the human kit's own cloth and skin materials: crest, sponsor and squad numbers, folds in real millimetres, tonal jersey design, sweat and grass stains. */
import * as THREE from 'three';
import type { Human } from '../../kits/human';
import { makeTexture } from '../../kits/materials';

export interface Strip { team: 0 | 1; sponsor: string; ink: string; crest: [string, string, string]; }
export const STRIPS: [Strip, Strip] = [{ team: 0, sponsor: 'ORBITA AIR', ink: '#f6f3ec', crest: ['#f6f3ec', '#8d1119', '#e0b04a'] }, { team: 1, sponsor: 'mira phone', ink: '#ffffff', crest: ['#ffffff', '#14306f', '#f0c83c'] }];
/** 512 px sheet: upper half = back (name over number), lower half = front (crest, sponsor, number) */
function sheet(s: Strip, num: number, name: string) {
  return makeTexture(512, 1024, c => {
    c.clearRect(0, 0, 512, 1024); c.fillStyle = s.ink; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; const F = '"Avenir Next Condensed", "Helvetica Neue", Arial, sans-serif';
    c.font = `800 74px ${F}`; const n = name.split(''), w = n.map(q => c.measureText(q).width + 5), W = w.reduce((a, q) => a + q, 0), k = Math.min(1, 450 / W); c.save(); c.translate(256 - W * k / 2, 92); c.scale(k, 1); let x = 0; n.forEach((q, i) => { c.fillText(q, x + w[i] / 2, 0); x += w[i]; }); c.restore();
    const number = (t: string, y: number, px: number) => { c.save(); c.translate(256, y); c.font = `900 ${px}px ${F}`; c.lineJoin = 'round'; c.lineWidth = px * 0.055; c.strokeStyle = s.crest[1]; c.strokeText(t, 0, 0); c.fillText(t, 0, 0); c.restore(); }; number(String(num), 440, 410);
    // front: crest on the wearer's left (right of the sheet), maker's chevron opposite, sponsor, number
    c.save(); c.translate(400, 512 + 74); const cr = (g: number) => { c.beginPath(); c.moveTo(-38 * g, -46 * g); c.quadraticCurveTo(0, -56 * g, 38 * g, -46 * g); c.lineTo(38 * g, 6 * g); c.quadraticCurveTo(34 * g, 40 * g, 0, 58 * g); c.quadraticCurveTo(-34 * g, 40 * g, -38 * g, 6 * g); c.closePath(); }; cr(1); c.fillStyle = s.crest[0]; c.fill(); cr(0.86); c.fillStyle = s.crest[1]; c.fill(); c.save(); cr(0.86); c.clip(); c.fillStyle = s.crest[2]; if (s.team) { c.fillRect(-40, -8, 80, 16); c.beginPath(); c.arc(0, -26, 11, 0, 7); c.fill(); } else { c.beginPath(); c.moveTo(-8, -60); c.lineTo(8, -60); c.lineTo(8, 70); c.lineTo(-8, 70); c.fill(); c.beginPath(); c.arc(0, 0, 18, 0, 7); c.fill(); c.fillStyle = s.crest[1]; c.beginPath(); c.arc(0, 0, 9, 0, 7); c.fill(); } c.restore(); c.restore();
    c.fillStyle = s.ink; c.save(); c.translate(116, 512 + 74); for (const q of [0, 1]) { c.beginPath(); c.moveTo(-26, 12 - q * 22); c.lineTo(0, -8 - q * 22); c.lineTo(26, 12 - q * 22); c.lineTo(26, 24 - q * 22); c.lineTo(0, 4 - q * 22); c.lineTo(-26, 24 - q * 22); c.fill(); } c.restore();
    c.font = `${s.team ? '700' : 'italic 900'} 88px "Avenir Next", "Helvetica Neue", Arial, sans-serif`; const sw = c.measureText(s.sponsor).width; c.save(); c.translate(256, 512 + 236); c.scale(Math.min(1, 440 / sw), 1); c.fillText(s.sponsor, 0, 0); c.restore(); number(String(num), 512 + 440, 190);
  }, { srgb: true, mipmaps: true, anisotropy: 8 });
}
const BUMP = /* glsl */`
uniform sampler2D jD; uniform vec4 jP; // x seed, y printed, z sweat, w dirt
float jr(vec2 p){ float q = 2. * vn(p) - 1.; q = 1. - q * q; return q * q * q; }
/** cloth height in metres over the pattern space of a garment part */
float jFold(vec2 u, float part, int sl){
  vec2 s = vec2(jP.x * 1.7, jP.x * .9), w = u + .03 * (vec2(vn(u * 11. + s), vn(u * 11. + s + 31.)) - .5); float h = 0.;
  if (sl == 0 && part < 1.5) { // body: creases pulled from the armpits, long diagonals, cloth gathered over the waistband
    float ax = abs(abs(w.x) - .215), ay = w.y - 1.33; float r = length(vec2(ax, ay)), th = atan(ay, ax); float pull = exp(-r * r * 46.);
    h += .0075 * pull * jr(vec2(th * 4.2 + s.x, r * 7. + sign(w.x) * 3.)); vec2 a = vec2(w.x * .74 + w.y * .67, -w.x * .67 + w.y * .74), b = vec2(w.x * .74 - w.y * .67, w.x * .67 + w.y * .74); float m = vn(u * 5. + s + 9.);
    h += .0085 * m * jr(vec2(a.x * 4., a.y * 17.) + s) + .0085 * (1. - m) * jr(vec2(b.x * 4., b.y * 17.) - s + 5.);
    float low = smoothstep(1.14, .96, w.y); h += .008 * low * jr(vec2(w.x * 21., w.y * 5.) + s.yx); h += .006 * exp(-pow((w.y - 1.03) * 14., 2.)) * jr(vec2(w.x * 6., w.y * 30.) + s); }
  else if (sl == 0) h += .0055 * jr(vec2((w.y + w.x * .45) * 24., w.x * 7. - w.y * 3.) + s) + .003 * jr(vec2(w.y * 12., w.x * 22.) + s + 4.);
  else if (sl == 2) { float top = smoothstep(.72, 1.02, w.y); h += (.004 + .005 * top) * jr(vec2(w.x * 26., w.y * 4.) + s) + .006 * jr(vec2((w.x + w.y * .6) * 5., (w.y - w.x * .7) * 17.) + s + 8.); }
  else if (sl == 10) h += .0022 * smoothstep(.2, .1, w.y) * jr(vec2(w.x * 5., w.y * 60.) + s);
  return h; }
`;
type MU = THREE.Material & { userData: { u?: Record<string, THREE.IUniform> } };
/** dress one player; returns the texture to dispose */
export function dress(h: Human, o: { strip?: Strip; num?: number; name?: string; seed: number; sweat: number; dirt: number }): THREE.Texture | null {
  const tex = o.strip ? sheet(o.strip, o.num!, o.name!) : null; const done = new Set<THREE.Material>();
  h.root.traverse(q => { const M = (q as THREE.Mesh).material as MU; if (!M || Array.isArray(M) || done.has(M)) return; const u = M.userData.u; if (!u) return; done.add(M); const prev = M.onBeforeCompile;
    if (u.uC1) { u.uD.value = tex ? 0 : u.uD.value; const P = { value: new THREE.Vector4(o.seed * 0.713 % 17, tex ? 1 + (o.strip!.team) : 0, o.sweat, o.dirt) }, D = { value: tex ?? u.tD.value };
      M.onBeforeCompile = (s, r) => { prev.call(M, s, r); s.uniforms.jP = P; s.uniforms.jD = D; s.fragmentShader = s.fragmentShader.replace('void main() {', BUMP + '\nvoid main() {')
        .replace('cc *= .80 + .4 * wv.a;', /* glsl */`float jh = jFold(vU, vD.z, sl); vec2 jg = vec2(jFold(vU + vec2(.003, 0.), vD.z, sl), jFold(vU + vec2(0., .003), vD.z, sl)) - jh; jg /= .003; jg *= min(1., .75 / max(length(jg), 1e-4)); float fwU = max(length(dFdx(vU)), length(dFdy(vU))), knit = 0.; bool body = sl == 0 && vD.z > .5 && vD.z < 1.5;
      if (jP.y > .5 && sl == 0) { float ax = abs(vU.x), aa = fwU * .7 + .0004; // tone-on-tone design, side panels, piping
        float ch = body ? fract((vU.y + ax * (jP.y < 1.5 ? .55 : 0.)) * 13.) : .9; if (jP.y < 1.5) cc *= 1. - .13 * smoothstep(.5 - aa * 13., .5 + aa * 13., ch) * float(body); else if (body) cc *= 1. - .16 * smoothstep(.36, .5, abs(fract(vU.x * 15.) - .5) + .12);
        if (body) { float px = .2515 + (1.2 - vU.y) * .03; float sp = smoothstep(px - .034 - aa, px - .034 + aa, ax) * (1. - smoothstep(px + .034 - aa, px + .034 + aa, ax)) * smoothstep(1.34, 1.33, vU.y); cc = mix(cc, cc * .42, sp); float pip = 1. - smoothstep(.0022, .0022 + aa, abs(abs(ax - px) - .034)); cc = mix(cc, uC2[0], pip * smoothstep(1.34, 1.33, vU.y) * .85); }
        if (body) { vec2 q; vec4 t = vec4(0.); vec2 g = vec2(1.); if (ax > .3) { q = vec2((.5027 - ax) * sign(vU.x) / .32 + .5, (vU.y - 1.045) / .345); } else q = vec2(-vU.x / .33 + .5, (vU.y - 1.055) / .335); if (all(greaterThan(q, vec2(.004))) && all(lessThan(q, vec2(.996)))) { vec2 k = vec2(q.x, ax > .3 ? .5 + q.y * .5 : q.y * .5); vec2 gx = dFdx(vU) * vec2(3.1, 1.46), gy = dFdy(vU) * vec2(3.1, 1.46); t = textureGrad(jD, k, gx, gy); cc = mix(cc, clamp(t.rgb / max(t.a, .35), 0., 1.), t.a * .96); S.y = mix(S.y, .42, t.a); } } }
      if (sl == 0 || sl == 2) { vec2 e = vU * vec2(420., 330.); e.x += .5 * mod(floor(e.y), 2.); knit = smoothstep(.0016, .0005, fwU); float eye = smoothstep(.34, .16, length(fract(e) - .5)); cc *= mix(1., 1.06 - .42 * eye, knit); }
      cc *= .84 + .32 * wv.a;`)
        .replace('diffuseColor.rgb = cc;', /* glsl */`float hv = sl == 0 ? smoothstep(.0, .011, jh) : sl == 2 ? smoothstep(.0, .010, jh) : 1.; cc *= mix(.74, 1.05, hv);
      float wet = 0.; if (body) { float n = vn(vU * 17. + jP.x) * .6 + vn(vU * 48.) * .25; float reg = max(exp(-pow(vU.x * 9., 2.) - pow((vU.y - 1.31) * 8., 2.)), max(exp(-pow((abs(vU.x) - .22) * 13., 2.) - pow((vU.y - 1.3) * 7., 2.)), exp(-pow((abs(vU.x) - .5) * 9., 2.) - pow((vU.y - 1.2) * 5., 2.)))); wet = smoothstep(.52, .72, reg * .75 * jP.z + n * .55 * step(.02, jP.z)); }
      cc *= 1. - .36 * wet; float dn = vn(vU * vec2(23., 14.) + jP.x * 3.) * .65 + vn(vU * 70.) * .35, dz = sl == 2 ? smoothstep(.85, .62, vU.y) * smoothstep(.30, .08, abs(vU.x - .02)) * .55 : sl == 10 ? smoothstep(.12, .34, vU.y) * .55 : body ? smoothstep(1.02, .92, vU.y) * .3 : 0.; float dirt = smoothstep(.66, 1.0, dn + dz * jP.w * .6) * jP.w * step(.01, dz) * (.45 + .55 * vn(vU * vec2(320., 60.))); cc = mix(cc, cc * vec3(.55, .60, .34) + vec3(.010, .014, .003), dirt * .75); diffuseColor.rgb = cc;`)
        .replace('float metalnessFactor = W0.x;', 'float metalnessFactor = W0.x; roughnessFactor = clamp(roughnessFactor - .24 * wet - (sl == 0 ? .08 : 0.), .3, 1.);')
        .replace('normal = normalize(tb * vec3(nn, 1.)); }', 'normal = normalize(tb * vec3(nn - (gl_FrontFacing ? 1. : -1.) * jg, 1.)); }'); }; M.customProgramCacheKey = () => 'sports-jersey'; M.needsUpdate = true; }
    else if (u.uLip) { const sw = { value: o.sweat }; M.onBeforeCompile = (s, r) => { prev.call(M, s, r); s.uniforms.uSw = sw; s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uSw; float limb(vec2 u){ return .011 * vn(u * vec2(19., 7.) + 3.) + .0045 * vn(u * vec2(46., 17.)) + .0012 * vn(u * vec2(150., 60.)); }\nvoid main() {').replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      if (teeth < .5 && !lash && !brd) { vec2 sq = vD.x < .5 ? vU * vec2(.3, .29) : vU; float film = smoothstep(.3, .7, vn(sq * 38.) * .6 + vn(sq * 140.) * .4); float fwS = length(fwidth(sq)); vec2 bc = sq * 520., bi = floor(bc); float bead = smoothstep(.34, .12, length(fract(bc) - .5 - (h21(bi) - .5) * .3)) * step(.72, h21(bi + 3.)) * smoothstep(.0009, .0003, fwS); roughnessFactor = mix(roughnessFactor, mix(.46, .32, film), uSw * (vD.x > 7.5 ? .6 : .8)); roughnessFactor = mix(roughnessFactor, .12, bead * uSw); diffuseColor.rgb *= 1. - .07 * film * uSw; if (vD.x > 7.5) diffuseColor.rgb *= mix(vec3(1.06, .97, .94), vec3(.93, .97, .95), vn(sq * vec2(26., 11.))) * (.93 + .14 * vn(sq * vec2(900., 120.)) * smoothstep(.0025, .0008, fwS)); }`).replace('#include <lights_fragment_begin>', `if (vD.x > 7.5 && vD.x < 8.9) { vec2 e = vec2(.004, 0.); float h0 = limb(vU); mat3 tl = tbnUV(-vViewPosition, normal, vU); normal = normalize(tl * vec3(-(limb(vU + e) - h0) / e.x, -(limb(vU + e.yx) - h0) / e.x, 1.)); }\n#include <lights_fragment_begin>`); }; M.customProgramCacheKey = () => 'sports-skin'; M.needsUpdate = true; } });
  return tex;
}
