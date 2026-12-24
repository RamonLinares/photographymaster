/**
 * Physically based sky: Rayleigh/Mie/ozone atmosphere with multiple scattering (solved on the CPU at build time, ~40 ms), ray-marched volumetric clouds
 * baked once into a hemispherical map (free at run time), sun/moon/stars, PMREM environment, cascaded sun shadow and matching aerial fog.
 */
import { SKY_Z } from '../core/depth';
import * as THREE from 'three';
import type { Quality } from '../core/types';
import { FOG_A, FOG_B, FOG_COLOR_GLSL, POLAR } from '../core/shaders';
export * from './atmosphere';

export interface SkyOpts {
  /** degrees above the horizon. Negative = twilight. With `night` it is the elevation of the moon. */ sunElevation: number;
  /** degrees, 0 = -Z, 90 = +X */ sunAzimuth: number;
  /** 1 crystal .. 2.5 normal .. 8 hazy */ turbidity?: number; /** 0..1 */ clouds?: number; cloudType?: 'cumulus' | 'cirrus' | 'overcast';
  night?: boolean; /** 0..1 */ stars?: number; moon?: boolean; /** 0..1 warm light dome of a city */ cityGlow?: number; /** haze tint (sRGB hex) mixed into the horizon */ horizon?: number;
}
export interface CreateSkyOpts extends SkyOpts {
  /** absolute three.js intensity of the sun (default: derived, ~3.3 at noon) */ sunIntensity?: number; /** scene.environmentIntensity (default 1) */ envIntensity?: number;
  /** 1/m: 63% fog at 1/density metres (default derived ~0.0004) */ fogDensity?: number; /** sRGB hex, overrides the derived horizon colour */ fogColor?: number;
  /** metres of shadow in front of a normal lens (default 110) */ shadowRange?: number;
  /** scale height of the fog in metres (default 350; 15..40 = ground mist) */ fogHeight?: number; /** height where the mist sits */ fogBase?: number;
  /** strength of the glow of the fog toward the sun (default 1) */ fogSun?: number; /** different cloudscapes */ seed?: number; /** brightness of the visible dome and of the ambient light (default 1) */ skyIntensity?: number;
  /** mean ground colour seen by the environment (sRGB hex) */ groundColor?: number; /** deg/s cloud drift */ wind?: number; /** false = no shadows */ shadows?: boolean;
}
export interface LightRig { sun: THREE.DirectionalLight; sky: THREE.Mesh; env: THREE.Texture; sunDir: THREE.Vector3; sunColor: THREE.Color; /** average colour of the horizon */ fogColor: THREE.Color; update(dt: number, focus: THREE.Vector3): void; setWetness(v: number): void; dispose(): void }

type V3 = [number, number, number];
// ------------------------------------------------------------------ atmosphere (CPU) ------------------------------
const RG = 6360, RT = 6460, BR: V3 = [5.802e-3, 13.558e-3, 33.1e-3], BO: V3 = [0.65e-3, 1.881e-3, 0.085e-3], BMS = 3.996e-3, BME = 4.44e-3;
const TW = 128, TH = 32; const HH = Math.sqrt(RT * RT - RG * RG);
const LUM = (c: ArrayLike<number>) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
class Atmosphere {
  private tl = new Float32Array(TW * TH * 3); private ms = new Float32Array(16 * 16 * 3); private bms: number; private bme: number;
  constructor(turbidity: number) {
    const m = 0.35 + turbidity * 0.42; this.bms = BMS * m; this.bme = BME * m;
    for (let j = 0; j < TH; j++) { const rho = HH * j / (TH - 1), r = Math.sqrt(rho * rho + RG * RG); for (let i = 0; i < TW; i++) { const dmin = RT - r, dmax = rho + HH, d = dmin + (i / (TW - 1)) * (dmax - dmin); const mu = d === 0 ? 1 : Math.max(-1, Math.min(1, (HH * HH - rho * rho - d * d) / (2 * r * d))); const o = [0, 0, 0]; const n = 40, dt = d / n; for (let k = 0; k < n; k++) { const t = (k + 0.5) * dt, h = Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG; const R = Math.exp(-h / 8), M = Math.exp(-h / 1.2) * this.bme, O = Math.max(0, 1 - Math.abs(h - 25) / 15); for (let c = 0; c < 3; c++) o[c] += (BR[c] * R + M + BO[c] * O) * dt; } for (let c = 0; c < 3; c++) this.tl[(j * TW + i) * 3 + c] = Math.exp(-o[c]); } }
    // Hillaire 2020 multiple scattering
    const nd = 48; const q: V3 = [0, 0, 0], tt: V3 = [0, 0, 0];
    for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const mus = i / 15 * 1.3 - 0.3, r = RG + 0.05 + (j / 15) ** 2 * 98; const L = [0, 0, 0], F = [0, 0, 0]; const sx = Math.sqrt(Math.max(0, 1 - mus * mus));
      for (let k = 0; k < nd; k++) { const mu = 1 - 2 * (k + 0.5) / nd, ph = k * 2.39996, s = Math.sqrt(1 - mu * mu), nu = s * Math.cos(ph) * sx + mu * mus; const g = hit(r, mu, RG), tmax = g > 0 ? g : hit(r, mu, RT); const n = 14, dt = tmax / n; const T = [1, 1, 1];
        for (let a = 0; a < n; a++) { const t = (a + 0.4) * dt, rr = Math.sqrt(r * r + t * t + 2 * r * mu * t), h = rr - RG; const R = Math.exp(-h / 8), M = Math.exp(-h / 1.2), O = Math.max(0, 1 - Math.abs(h - 25) / 15); this.sunT(rr, (r * mus + t * nu) / rr, q); for (let c = 0; c < 3; c++) { const sc = BR[c] * R + this.bms * M, ex = BR[c] * R + this.bme * M + BO[c] * O, e = Math.exp(-ex * dt), I = (1 - e) / Math.max(ex, 1e-9); L[c] += T[c] * sc * I * q[c] / (4 * Math.PI); F[c] += T[c] * sc * I; T[c] *= e; } }
        if (g > 0) { const rr = RG + 0.01; this.sunT(rr, (r * mus + g * nu) / RG, tt); const cs = Math.max(0, (r * mus + g * nu) / RG); for (let c = 0; c < 3; c++) L[c] += T[c] * tt[c] * cs * 0.3 / Math.PI; } }
      for (let c = 0; c < 3; c++) this.ms[(j * 16 + i) * 3 + c] = (L[c] / nd) / (1 - Math.min(0.95, F[c] / nd)); }
  }
  /** sun transmittance at radius r (0 when the earth is in the way, soft) */
  sunT(r: number, mu: number, out: V3): V3 {
    const rho = Math.sqrt(Math.max(0, r * r - RG * RG)), hz = -rho / r; const vis = Math.max(0, Math.min(1, (mu - hz) / 0.009 + 0.5)); if (vis <= 0) { out[0] = out[1] = out[2] = 0; return out; } mu = Math.max(mu, hz + 1e-4);
    const disc = r * r * (mu * mu - 1) + RT * RT, d = Math.max(0, -r * mu + Math.sqrt(Math.max(0, disc))), dmin = RT - r, dmax = rho + HH; const x = Math.min(1, Math.max(0, (d - dmin) / Math.max(1e-6, dmax - dmin))) * (TW - 1), y = Math.min(1, rho / HH) * (TH - 1); const x0 = Math.min(TW - 2, x | 0), y0 = Math.min(TH - 2, y | 0), fx = x - x0, fy = y - y0;
    for (let c = 0; c < 3; c++) { const a = this.tl[(y0 * TW + x0) * 3 + c], b = this.tl[(y0 * TW + x0 + 1) * 3 + c], e = this.tl[((y0 + 1) * TW + x0) * 3 + c], f = this.tl[((y0 + 1) * TW + x0 + 1) * 3 + c]; out[c] = ((a + (b - a) * fx) * (1 - fy) + (e + (f - e) * fx) * fy) * vis; } return out;
  }
  private multi(h: number, mus: number, out: V3) { const x = Math.min(1, Math.max(0, (mus + 0.3) / 1.3)) * 15, y = Math.sqrt(Math.min(1, Math.max(0, h / 98))) * 15; const x0 = Math.min(14, x | 0), y0 = Math.min(14, y | 0), fx = x - x0, fy = y - y0; for (let c = 0; c < 3; c++) { const a = this.ms[(y0 * 16 + x0) * 3 + c], b = this.ms[(y0 * 16 + x0 + 1) * 3 + c], e = this.ms[((y0 + 1) * 16 + x0) * 3 + c], f = this.ms[((y0 + 1) * 16 + x0 + 1) * 3 + c]; out[c] = (a + (b - a) * fx) * (1 - fy) + (e + (f - e) * fx) * fy; } }
  /** radiance for a view elevation / azimuth from the sun. ray = rayleigh+multi, mie = single mie without its phase function */
  view(el: number, az: number, sunEl: number, ray: V3, mie: V3) {
    const r = RG + 0.25, mu = Math.sin(el), s = Math.cos(el), mus = Math.sin(sunEl), nu = s * Math.cos(az) * Math.cos(sunEl) + mu * mus; const tmax = hit(r, mu, RT), n = 30; const T = [1, 1, 1]; const pr = 3 / (16 * Math.PI) * (1 + nu * nu); ray[0] = ray[1] = ray[2] = mie[0] = mie[1] = mie[2] = 0; let t0 = 0;
    for (let a = 0; a < n; a++) { const t1 = tmax * ((a + 1) / n) ** 2.2, dt = t1 - t0, t = t0 + dt * 0.45; t0 = t1; const rr = Math.sqrt(r * r + t * t + 2 * r * mu * t), h = Math.max(0, rr - RG), ms = (r * mus + t * nu) / rr; const R = Math.exp(-h / 8), M = Math.exp(-h / 1.2), O = Math.max(0, 1 - Math.abs(h - 25) / 15); this.sunT(rr, ms, Q); this.multi(h, ms, P);
      for (let c = 0; c < 3; c++) { const ex = BR[c] * R + this.bme * M + BO[c] * O, e = Math.exp(-ex * dt), I = T[c] * (1 - e) / Math.max(ex, 1e-9); ray[c] += I * (BR[c] * R * (pr * Q[c] + P[c]) + this.bms * M * P[c]); mie[c] += I * this.bms * M * Q[c]; T[c] *= e; } }
  }
}
const Q: V3 = [0, 0, 0], P: V3 = [0, 0, 0];
const hit = (r: number, mu: number, R: number) => { const d = r * r * (mu * mu - 1) + R * R; if (d < 0) return -1; const q = Math.sqrt(d); return R < r ? (mu < 0 ? -r * mu - q : -1) : -r * mu + q; };
const G = 0.78; const miePhase = (nu: number) => 3 / (8 * Math.PI) * ((1 - G * G) * (1 + nu * nu)) / ((2 + G * G) * Math.pow(Math.max(1e-4, 1 + G * G - 2 * G * nu), 1.5));

// ------------------------------------------------------------------ shaders ---------------------------------------
const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;
/** tileable noise volume: R perlin-worley, GBA worley octaves */
const NOISE_FS = /* glsl */`precision highp float; varying vec2 vUv; uniform float z;
vec3 h33( vec3 p, float n ){ p = mod( p, n ); uvec3 q = uvec3( ivec3( p ) ) * uvec3( 1597334673U, 3812015801U, 2798796415U ); q = ( q.x ^ q.y ^ q.z ) * uvec3( 1597334673U, 3812015801U, 2798796415U ); return vec3( q ) * ( 1.0 / float( 0xffffffffU ) ); }
float worley( vec3 p, float n ){ p *= n; vec3 i = floor( p ), f = fract( p ); float d = 1.0; for( int x=-1;x<=1;x++ ) for( int y=-1;y<=1;y++ ) for( int k=-1;k<=1;k++ ){ vec3 o = vec3( x,y,k ); vec3 r = o + h33( i + o, n ) - f; d = min( d, dot( r, r ) ); } return 1.0 - sqrt( d ); }
float grad( vec3 i, vec3 f, float n ){ return dot( h33( i, n ) * 2.0 - 1.0, f ); }
float perlin( vec3 p, float n ){ p *= n; vec3 i = floor( p ), f = fract( p ), u = f*f*f*( f*( f*6.0-15.0 )+10.0 ); vec2 e = vec2( 0, 1 );
 return mix( mix( mix( grad( i, f, n ), grad( i+e.yxx, f-e.yxx, n ), u.x ), mix( grad( i+e.xyx, f-e.xyx, n ), grad( i+e.yyx, f-e.yyx, n ), u.x ), u.y ), mix( mix( grad( i+e.xxy, f-e.xxy, n ), grad( i+e.yxy, f-e.yxy, n ), u.x ), mix( grad( i+e.xyy, f-e.xyy, n ), grad( i+e.yyy, f-e.yyy, n ), u.x ), u.y ), u.z ); }
void main(){ vec3 p = vec3( vUv, z ); float a = 1.0, f = 4.0, s = 0.0; for( int i=0;i<5;i++ ){ s += perlin( p, f ) * a; f *= 2.0; a *= 0.55; } s = clamp( s * 0.62 + 0.5, 0.0, 1.0 );
 float w1 = worley( p, 5.0 ), w2 = worley( p, 10.0 ), w3 = worley( p, 20.0 ), w4 = worley( p, 40.0 ); float wf = w1 * 0.6 + w2 * 0.28 + w3 * 0.12; float pw = clamp( ( s - ( 1.0 - wf ) * 0.62 ) / ( 1.0 - ( 1.0 - wf ) * 0.62 ), 0.0, 1.0 );
 gl_FragColor = vec4( pw, w2 * 0.62 + w3 * 0.26 + w4 * 0.12, w3 * 0.65 + w4 * 0.35, s ); }`;
const CLOUD_FS = /* glsl */`precision highp float; precision highp sampler3D; varying vec2 vUv; uniform sampler3D tN; uniform vec3 sunDir, sunE, ambTop, ambBot, haze, glow; uniform float amount, type, seed;
const float R = 6360000.0; const float PI = 3.14159265;
float hg( float c, float g ){ float g2 = g*g; return ( 1.0 - g2 ) / ( 4.0 * PI * pow( 1.0 + g2 - 2.0 * g * c, 1.5 ) ); }
float ign( vec2 p ){ return fract( 52.9829189 * fract( dot( p, vec2( .06711056, .00583715 ) ) ) ); }
float shell( vec3 d, float h ){ float b = R * d.y; return -b + sqrt( b * b + 2.0 * R * h + h * h ); }
float alt( vec3 p ){ return length( p + vec3( 0, R, 0 ) ) - R; }
float remap( float v, float a, float b ){ return clamp( ( v - a ) / max( b - a, 1e-4 ), 0.0, 1.0 ); }
uniform float hB, hT;
float dens( vec3 p, bool fine ){
 float h = ( alt( p ) - hB ) / ( hT - hB ); if( h < 0.0 || h > 1.0 ) return 0.0; vec3 q = p + vec3( seed * 7717.0, 0.0, seed * 3331.0 );
 float d;
 if( type > 1.5 ){ // overcast: continuous lumpy deck
  float big = texture( tN, vec3( q.xz / 17000.0, 0.37 ) ).a, m = texture( tN, vec3( q.xz / 5200.0, 0.11 ).xzy ).r; float base = 0.42 - big * 0.42 - m * 0.22; d = remap( h, base, base + 0.35 ) * ( 0.55 + 0.6 * texture( tN, q / 2600.0 ).a ) * smoothstep( 1.0, 0.8, h );
  if( fine ) d = remap( d, texture( tN, q / 900.0 ).g * 0.3 * ( 1.0 - h ), 1.0 ); return d * 0.7;
 }
 float field = texture( tN, vec3( q.xz / 31000.0, 0.71 ) ).a; float cov = clamp( amount * 0.95 + ( field - 0.5 ) * 1.5, 0.0, 1.0 );
 float top = 0.35 + 0.65 * remap( texture( tN, vec3( q.xz / 9000.0, 0.23 ) ).a, 0.3, 0.75 ); float hh = h / top; if( hh > 1.0 ) return 0.0;
 float n = texture( tN, q / vec3( 5600.0, 5000.0, 5600.0 ) ).r; float shape = smoothstep( 0.0, 0.07, hh ) * pow( 1.0 - hh, 0.55 );
 d = remap( n * mix( 0.72, 1.0, shape ) + shape * 0.16, 1.0 - cov * 0.86, 1.02 ) * smoothstep( 0.0, 0.05, hh ) * smoothstep( 1.0, 0.7, hh );
 if( fine && d > 0.0 ){ vec4 w = texture( tN, q / 1250.0 ); vec4 w2 = texture( tN, q / 390.0 ); float e = mix( w.g, w.b, 0.3 ) * 0.7 + w2.g * 0.3; e = mix( 1.0 - e, e, clamp( hh * 5.0, 0.0, 1.0 ) ); d = remap( d, ( 1.0 - e ) * 0.55, 1.0 ); }
 return d;
}
float tauSun( vec3 p ){ float t = 0.0, s = 45.0, o = 0.0; for( int i=0;i<7;i++ ){ o += dens( p + sunDir * ( t + s * 0.5 ), i < 3 ) * s; t += s; s *= 1.75; } return o; }
void main(){
 float el = vUv.y * vUv.y * 1.5707963, az = vUv.x * 6.2831853; vec3 dir = vec3( cos( el ) * sin( az ), sin( el ), -cos( el ) * cos( az ) );
 float cs = dot( dir, sunDir ); vec3 col = vec3( 0 ); float T = 1.0; float K = type > 1.5 ? 0.022 : 0.034;
 if( type < 0.5 || type > 1.5 ){
  float a = shell( dir, hB ), b = min( shell( dir, hT ), a + 30000.0 ); float fs = max( 26.0, ( b - a ) / 170.0 ), t = a + fs * ( ign( gl_FragCoord.xy ) - 0.5 ) * 0.45; float dist = 0.0, dw = 0.0; int gap = 9;
  for( int i=0;i<260;i++ ){ if( t > b ) break; vec3 p = dir * t; float dt = fs;
   if( gap > 5 ){ if( dens( p, false ) > 0.0 ){ gap = 0; t -= fs * 2.0; } else t += fs * 3.0; continue; }
   float d = dens( p, true );
   if( d > 0.002 ){ gap = 0; float h = clamp( ( alt( p ) - hB ) / ( hT - hB ), 0.0, 1.0 ); float tau = tauSun( p ) * K; float ex = d * K; vec3 L = vec3( 0 ); float A = 1.0, B = 1.0, g = 1.0;
    for( int o=0;o<4;o++ ){ L += sunE * A * exp( -tau * B ) * mix( hg( cs, 0.82 * g ), hg( cs, -0.22 * g ), 0.42 ); A *= 0.68; B *= 0.36; g *= 0.55; }
    L *= 2.7 * mix( 1.0, 1.0 - exp( -tau * 1.6 - d * 1.8 ), 0.55 * ( 0.5 - 0.5 * cs ) + 0.12 );
    L += mix( ambBot, ambTop, smoothstep( 0.0, 0.9, h ) ) * ( 0.45 + 0.55 * exp( -d * 2.0 ) ) + glow * exp( -h * 5.0 );
    float tr = exp( -ex * dt ); col += T * L * ( 1.0 - tr ); dw += T * ( 1.0 - tr ); dist += t * T * ( 1.0 - tr ); T *= tr; if( T < 0.004 ) { T = 0.0; break; } } else gap++;
   t += dt; }
  if( dw > 0.0 ){ dist /= dw; float f = 1.0 - exp( -dist / ( type > 1.5 ? 24000.0 : 42000.0 ) ); f = f * f * ( 3.0 - 2.0 * f ); col = mix( col, haze * ( 1.0 - T ), f ); float fade = smoothstep( 120000.0, 50000.0, dist ); col *= fade; T = 1.0 - ( 1.0 - T ) * fade; }
 }
 // high ice clouds
 float ci = type < 0.5 ? amount * 0.45 + 0.08 : type < 1.5 ? amount : 0.0;
 if( ci > 0.0 ){ float t = shell( dir, 9000.0 ); vec2 q = ( dir * t ).xz / 1000.0 + seed * 13.7; vec2 q0; float ca = cos( 0.6 + seed ), sa = sin( 0.6 + seed ); q = mat2( ca, sa, -sa, ca ) * q; q0 = q;
  vec2 wp = vec2( texture( tN, vec3( q / 95.0, 0.2 ) ).a, texture( tN, vec3( q / 95.0, 0.7 ) ).a ) - 0.5; q += wp * 7.0; float cover = texture( tN, vec3( q / 130.0, 0.5 ) ).a; float s = 0.0, am = 0.55; vec2 r = q * vec2( 0.011, 0.05 );
  for( int i=0;i<5;i++ ){ s += am * texture( tN, vec3( r, 0.31 + float( i ) * 0.17 ) ).a; r = r * vec2( 1.9, 2.25 ) + s * 0.012; am *= 0.55; } float fib = texture( tN, vec3( ( q0 + wp * 4.0 ) * vec2( 0.035, 0.42 ), 0.9 ) ).a; s = s / 1.18 + ( fib - 0.5 ) * 0.16;
  float d = remap( s + ( cover - 0.5 ) * 1.1, 0.72 - ci * 0.42, 1.08 - ci * 0.25 ); d = pow( d, 1.25 ) * 0.92; d *= smoothstep( 260000.0, 60000.0, t );
  vec3 L = sunE * ( hg( cs, 0.75 ) * 0.9 + 0.16 ) * 1.15 + ambTop * 0.75 + glow * 0.12; L = mix( L, haze, 1.0 - exp( -t / 140000.0 ) ); float A = d * T; col += L * A; T *= 1.0 - d; }
 gl_FragColor = vec4( col, 1.0 - T ); }`;
const DOME_VS = /* glsl */`varying vec3 vDir; void main(){ vDir = ( modelMatrix * vec4( position, 0.0 ) ).xyz; vec4 p = projectionMatrix * vec4( ( viewMatrix * vec4( vDir, 0.0 ) ).xyz, 1.0 ); gl_Position = p; ${SKY_Z} }`;
const DOME_FS = /* glsl */`precision highp float; varying vec3 vDir; uniform sampler2D tRay, tMie, tCloud; uniform vec3 sunDir, sunDisc, moonDir, moonCol, glow, fogBase, ground, base; uniform vec4 pmFogA, pmFogB; uniform float stars, cloudRot, hazeAmt, moonSize, isEnv, uPol; uniform float gain;
${FOG_COLOR_GLSL}
float h21( vec2 p ){ vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float vn( vec2 p ){ vec2 i = floor( p ), f = fract( p ); f = f*f*( 3.0-2.0*f ); return mix( mix( h21( i ), h21( i+vec2( 1,0 ) ), f.x ), mix( h21( i+vec2( 0,1 ) ), h21( i+vec2( 1,1 ) ), f.x ), f.y ); }
float fbm( vec2 p ){ float s = 0.0, a = 0.5; for( int i=0;i<5;i++ ){ s += a * vn( p ); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
vec3 starLayer( vec3 d, float n, float px, float dens ){ vec3 a = abs( d ); vec2 uv; float f; if( a.x > a.y && a.x > a.z ){ uv = d.yz / a.x; f = d.x > 0.0 ? 1.0 : 2.0; } else if( a.y > a.z ){ uv = d.xz / a.y; f = 3.0; } else { uv = d.xy / a.z; f = d.z > 0.0 ? 5.0 : 6.0; }
 vec2 g = uv * n, id = floor( g ), c = fract( g ) - 0.5; float r = h21( id + f * 71.3 ); if( r > dens ) return vec3( 0 ); vec2 o = vec2( h21( id + 3.1 + f ), h21( id + 9.7 + f ) ) * 0.7 - 0.35; float m = h21( id + 21.7 ); float dd = length( c - o ) / n; float mag = pow( m, 11.0 ) * 1.3 + 0.035; float w = px * ( 0.62 + 0.5 * mag ); float t = h21( id + 5.5 ); vec3 col = mix( vec3( 1.0, .72, .5 ), vec3( .68, .8, 1.0 ), smoothstep( .1, .7, t ) ); return col * mag * exp( -dd * dd / ( w * w ) ); }
void main(){ vec3 d = normalize( vDir ); float el = asin( clamp( d.y, -1.0, 1.0 ) ), e = max( el, 0.0 ); float v = sqrt( e / 1.5707963 ); vec2 hd = normalize( d.xz + 1e-6 ), hs = normalize( sunDir.xz + 1e-6 ); float az = acos( clamp( dot( hd, hs ), -1.0, 1.0 ) ) / 3.14159265;
 vec2 luv = ( vec2( az, v ) * 63.0 + 0.5 ) / 64.0; float cs = dot( d, sunDir ); const float g = 0.78; float ph = 3.0 / ( 8.0 * 3.14159265 ) * ( ( 1.0 - g*g ) * ( 1.0 + cs*cs ) ) / ( ( 2.0 + g*g ) * pow( 1.0 + g*g - 2.0*g*cs, 1.5 ) );
 vec3 c = texture2D( tRay, luv ).rgb + texture2D( tMie, luv ).rgb * ph + base; float px = length( fwidth( d ) );
 float gl = exp( -e * 5.5 ) * 0.75 + exp( -e * 1.6 ) * 0.16; c += glow * gl;
 float a = atan( d.x, -d.z ) / 6.2831853 + cloudRot; vec2 ct = vec2( 0.6 / float( textureSize( tCloud, 0 ).x ), 0.6 / float( textureSize( tCloud, 0 ).y ) ); vec4 cl = ( texture2D( tCloud, vec2( a, v ) + ct ) + texture2D( tCloud, vec2( a, v ) - ct ) + texture2D( tCloud, vec2( a + ct.x, v - ct.y ) ) + texture2D( tCloud, vec2( a - ct.x, v + ct.y ) ) ) * 0.25; float clear = 1.0 - cl.a;
 if( isEnv < 0.5 ){
  if( stars > 0.0 && d.y > 0.0 ){ float ext = smoothstep( 0.0, 0.35, d.y ); vec3 s = starLayer( d, 34.0, px, 0.55 ) * 2.2 + starLayer( d.zxy, 85.0, px, 0.5 ) * 0.55 + starLayer( d.yzx, 160.0, px, 0.35 ) * 0.22; vec3 mw = normalize( vec3( 0.5, 0.62, -0.6 ) ); float b = dot( d, mw ); vec2 mp = vec2( atan( dot( d, normalize( cross( mw, vec3( 0,1,0 ) ) ) ), dot( d, normalize( cross( cross( mw, vec3( 0,1,0 ) ), mw ) ) ) ), b ); float band = exp( -b * b * 22.0 ) * ( 0.35 + fbm( mp * vec2( 5.0, 9.0 ) ) ) ; float dust = smoothstep( 0.35, 0.65, fbm( mp * vec2( 7.0, 16.0 ) + 4.0 ) ); band *= mix( 1.0, 0.35, dust * exp( -b * b * 90.0 ) ); s += vec3( 0.62, 0.66, 0.85 ) * band * 0.05; c += s * stars * ext * clear; }
  // sun disc with limb darkening
  float an = acos( clamp( cs, -1.0, 1.0 ) ); float rs = 0.0062; float disc = smoothstep( rs + px * 0.6, rs - px * 0.6, an ); float limb = 0.45 + 0.55 * sqrt( max( 0.0, 1.0 - an * an / ( rs * rs ) ) ); c += sunDisc * disc * limb * clear * clear * smoothstep( -0.006, 0.004, el );
  if( moonSize > 0.0 ){ float mc = dot( d, moonDir ), ma = acos( clamp( mc, -1.0, 1.0 ) ); c += moonCol * ( exp( -ma * 26.0 ) * 0.055 + exp( -ma * 6.0 ) * 0.012 ) * ( 0.4 + 0.6 * clear );
   if( ma < moonSize * 1.3 ){ vec3 mx = normalize( cross( moonDir, vec3( 0, 1, 0 ) ) ), my = cross( mx, moonDir ); vec2 q = vec2( dot( d, mx ), dot( d, my ) ) / moonSize; float r2 = dot( q, q ); float md = smoothstep( 1.0 + px / moonSize, 1.0 - px / moonSize, sqrt( r2 ) ); vec3 N = vec3( q, sqrt( max( 0.0, 1.0 - r2 ) ) ); float lam = smoothstep( -0.05, 0.35, dot( N, normalize( vec3( -0.62, 0.22, 0.75 ) ) ) ); float mar = fbm( q * 2.1 + 3.7 ), cra = fbm( q * 9.0 + 1.0 ); float alb = mix( 1.0, 0.5, smoothstep( 0.42, 0.6, mar ) ) * ( 0.8 + 0.4 * cra ); c = mix( c, c * 0.35 + moonCol * alb * ( lam + 0.015 ), md * clear ); } }
 }
 c = c * clear + cl.rgb;
 // horizon haze, identical to the fog on distant geometry
 vec3 fc = fogBase + pmFogTint( normalize( vec3( d.x, max( d.y, 0.0 ), d.z ) ) ); c = mix( c, fc, hazeAmt * exp( -e * 19.0 ) ); if( el < 0.0 ) c = mix( fc, isEnv > 0.5 ? ground : fc, isEnv > 0.5 ? smoothstep( 0.0, -0.12, el ) : 0.0 );
 if( isEnv < 0.5 && uPol > 0.001 ){ float s2 = cs*cs, dop = pow( ( 1.0 - s2 ) / ( 1.0 + s2 ), 0.7 ); float blue = clamp( ( c.b - c.r ) / max( c.b, 1e-4 ) * 2.6, 0.0, 1.0 ); c *= mix( vec3( 1.0 ), vec3( 0.34, 0.5, 0.74 ), uPol * dop * blue ); }
 gl_FragColor = vec4( min( c * gain, vec3( 900.0 ) ), 1.0 ); }`;

// ------------------------------------------------------------------ helpers ---------------------------------------
let noiseRT: THREE.WebGL3DRenderTarget | null = null, noiseOwner: THREE.WebGLRenderer | null = null;
const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
function drawTo(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget, layers = 1, keep = false) {
  const s = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; s.add(q); const old = r.getRenderTarget(), ac = r.autoClear, sh = r.shadowMap.autoUpdate; r.autoClear = false; r.shadowMap.autoUpdate = false;
  for (let i = 0; i < layers; i++) { if (layers > 1) m.uniforms.z.value = (i + 0.5) / layers; r.setRenderTarget(t, layers > 1 ? i : 0); r.render(s, fsCam); }
  r.setRenderTarget(old); r.autoClear = ac; r.shadowMap.autoUpdate = sh; q.geometry.dispose(); if (!keep) m.dispose();
}
function noiseVolume(r: THREE.WebGLRenderer) {
  if (noiseRT && noiseOwner === r) return noiseRT.texture; const n = 128; noiseOwner = r; noiseRT = new THREE.WebGL3DRenderTarget(n, n, n, { depthBuffer: false, format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); const t = noiseRT.texture; t.wrapS = t.wrapT = (t as any).wrapR = THREE.RepeatWrapping; t.userData.shared = true;
  drawTo(r, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: NOISE_FS, uniforms: { z: { value: 0 } }, depthTest: false, depthWrite: false }), noiseRT as any, n); return t;
}
const halfTex = (d: Float32Array, w: number, h: number) => { const a = new Uint16Array(w * h * 4); for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) a[i * 4 + c] = THREE.DataUtils.toHalfFloat(Math.min(60000, d[i * 3 + c])); a[i * 4 + 3] = 0x3c00; } const t = new THREE.DataTexture(a, w, h, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const curve = (x: number, pts: [number, number][]) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, b] = pts[i - 1], [c, d] = pts[i]; return b + (d - b) * (x - a) / (c - a); } return pts[pts.length - 1][1]; };

// ------------------------------------------------------------------ cascaded sun ----------------------------------
const _m = new THREE.Matrix4(), _v2l = new THREE.Matrix4(), _dir = new THREE.Vector3(), _upv = new THREE.Vector3(), _c = new THREE.Vector3(), _o0 = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(); const _pts = Array.from({ length: 8 }, () => new THREE.Vector3());
/** Two view-fitted cascades. The near one covers what is close to a normal lens, or hugs the focus plane of a telephoto (camera.userData.focusDistance). */
class SunShadow extends THREE.LightShadow<THREE.OrthographicCamera> {
  isSunLightShadow = true; range = 110; focusDist = 6; /** penumbra jitter used by the photo capture, -1..1 */ jitter = new THREE.Vector2();
  private cams = [new THREE.OrthographicCamera(), new THREE.OrthographicCamera()]; private mats = [new THREE.Matrix4(), new THREE.Matrix4()]; private frs = [new THREE.Frustum(), new THREE.Frustum()]; _cascadeData = [new THREE.Vector4(), new THREE.Vector4()];
  constructor() { super(new THREE.OrthographicCamera(-5, 5, 5, -5, 0.5, 500)); const s = this as any; s._viewportCount = 2; s._frameExtents.set(2, 1); s._viewports = [new THREE.Vector4(0, 0, 1, 1), new THREE.Vector4(1, 0, 1, 1)]; this.camera.near = 0.5; }
  getCamera(i = 0) { return this.cams[i]; } getMatrix(i = 0) { return this.mats[i]; } getFrustum(i = 0) { return this.frs[i]; }
  updateMatrices(light: THREE.Light, cam?: THREE.PerspectiveCamera) {
    if (!cam?.isPerspectiveCamera) return; const inset = 5 / this.mapSize.x; const s = this as any; for (let i = 0; i < 2; i++) s._viewports[i].set(i + inset, inset, 1 - 2 * inset, 1 - 2 * inset); const res = this.mapSize.x * (1 - 2 * inset);
    const th = Math.tan(cam.fov * 0.00872665) / cam.zoom, tw = th * cam.aspect, tele = Math.max(1, 0.6 / th); const fd = cam.userData.focusDistance as number | undefined; const far = Math.min(cam.far, Math.max(this.range, Math.min(900, (fd ?? 0) * 1.7)));
    let a0 = 0, b0 = Math.min(far * 0.6, Math.max(15, this.focusDist * 1.8)); if (fd && tele > 1.4 && fd > 9) { const half = Math.max(5, fd * 0.22, fd * th * 1.3); a0 = Math.max(0, fd - half); b0 = Math.min(far, fd + half); }
    _dir.setFromMatrixPosition(light.matrixWorld).negate().normalize(); if (this.jitter.x || this.jitter.y) { _r.set(1, 0, 0).cross(_dir).normalize(); _u.crossVectors(_dir, _r); _dir.addScaledVector(_r, this.jitter.x * 0.0085).addScaledVector(_u, this.jitter.y * 0.0085).normalize(); }
    _upv.set(0, 1, 0); if (Math.abs(_dir.y) > 0.99) _upv.set(0, 0, 1); _m.lookAt(_o0, _dir, _upv); _v2l.copy(_m).transpose().multiply(cam.matrixWorld);
    const fill = (a: number, b: number) => { let k = 0; for (const z of [Math.max(a, cam.near), b]) for (const x of [-1, 1]) for (const y of [-1, 1]) _pts[k++].set(x * z * tw, y * z * th, -z).applyMatrix4(_v2l); };
    fill(0, far); let maxZ = -Infinity; for (const p of _pts) maxZ = Math.max(maxZ, p.z); maxZ += Math.min(140, Math.max(60, far * 0.8));
    const S = [[a0, b0], [0, far]];
    for (let i = 0; i < 2; i++) { const [a, b] = S[i]; fill(a, b); // tightest rotation-stable sphere on the axis
      const k2 = th * th + tw * tw; const zc = Math.min(b, (a + b) / 2 * (1 + k2)); let rad = Math.sqrt(Math.max((b - zc) ** 2 + b * b * k2, (a - zc) ** 2 + a * a * k2)); rad = Math.ceil(rad * 16) / 16; let minZ = Infinity; for (const p of _pts) minZ = Math.min(minZ, p.z);
      _c.set(0, 0, -zc).applyMatrix4(_v2l); const tx = 2 * rad / res; _c.x = Math.round(_c.x / tx) * tx; _c.y = Math.round(_c.y / tx) * tx; _c.z = maxZ + 0.5; const depth = maxZ - minZ + 2; _c.applyMatrix4(_m);
      const c = this.cams[i]; c.position.copy(_c); c.quaternion.setFromRotationMatrix(_m); c.left = -rad; c.right = rad; c.top = rad; c.bottom = -rad; c.near = 0.5; c.far = depth; (c as any)._reversedDepth = (this.camera as any).reversedDepth; c.updateProjectionMatrix(); c.updateMatrixWorld();
      this._cascadeData[i].set(i === 0 && a > 0 ? a : -1e10, b, b - (b - a) * 0.12, tx); s._updateMatrix(c, this.mats[i], this.frs[i], s._viewports[i]); if (i === 0) this.bias = -tx * 0.8 / depth; }
  }
}
class Sun extends THREE.DirectionalLight { isSunLight = true; constructor() { super(0xffffff, 1); (this as any).isDirectionalLight = false; this.shadow = new SunShadow() as any; } }

// ------------------------------------------------------------------ public ----------------------------------------
export function createSky(ctx: { scene: THREE.Scene; renderer: THREE.WebGLRenderer; quality: Quality }, o: CreateSkyOpts): LightRig {
  const { scene, renderer, quality } = ctx; const type = o.cloudType ?? 'cumulus', overcast = type === 'overcast', amount = Math.max(0, Math.min(1, o.clouds ?? 0.35)); const moonlit = !!o.night && o.sunElevation > -1;
  // elevation of the real sun (drives the atmosphere) and of the light that casts shadows
  const sunDeg = o.night ? (moonlit ? -9.5 : Math.min(o.sunElevation, -5)) : o.sunElevation; const night = smooth(-4, -10, sunDeg), dusk = smooth(1, -5, sunDeg); const showMoon = o.moon ?? (night > 0.5);
  const rad = Math.PI / 180, dirOf = (el: number, az: number) => new THREE.Vector3(Math.sin(az * rad) * Math.cos(el * rad), Math.sin(el * rad), -Math.cos(az * rad) * Math.cos(el * rad));
  const realSun = dirOf(sunDeg, moonlit ? o.sunAzimuth + 150 : o.sunAzimuth); const moonDir = dirOf(moonlit ? Math.max(8, o.sunElevation) : 34, moonlit ? o.sunAzimuth : o.sunAzimuth + 140); const lightIsMoon = sunDeg < -1.5; const sunDir = lightIsMoon ? moonDir.clone() : dirOf(Math.max(sunDeg, 0.6), o.sunAzimuth);
  const atm = new Atmosphere(o.turbidity ?? 2.2); const A = 64; const ray = new Float32Array(A * A * 3), mie = new Float32Array(A * A * 3); const a: V3 = [0, 0, 0], b: V3 = [0, 0, 0];
  const E: V3 = [0, 0, 0]; let wsum = 0;
  for (let j = 0; j < A; j++) { const el = (j / (A - 1)) ** 2 * Math.PI / 2, dv = Math.max(1e-4, 2 * (j / (A - 1)) / (A - 1) * Math.PI / 2); for (let i = 0; i < A; i++) { const az = i / (A - 1) * Math.PI; atm.view(el, az, sunDeg * rad, a, b); const nu = Math.cos(el) * Math.cos(az) * Math.cos(sunDeg * rad) + Math.sin(el) * Math.sin(sunDeg * rad), ph = Math.min(1.2, miePhase(nu)); const w = Math.cos(el) * Math.sin(el) * dv * (2 * Math.PI / A); wsum += w; for (let c = 0; c < 3; c++) { ray[(j * A + i) * 3 + c] = a[c]; mie[(j * A + i) * 3 + c] = b[c]; E[c] += (a[c] + b[c] * ph) * w; } } }
  for (let c = 0; c < 3; c++) E[c] *= Math.PI / Math.max(1e-6, wsum);
  const T: V3 = [0, 0, 0]; atm.sunT(RG + 0.05, Math.sin(Math.max(sunDeg, -0.4) * rad), T);
  // photographic normalisation: exposure 1 looks right at any hour, but dusk stays darker than noon
  const target = curve(sunDeg, [[-18, 0.05], [-12, 0.1], [-9, 0.19], [-6, 0.4], [-3, 0.75], [0, 1.3], [4, 2.1], [10, 2.7], [25, 3.3], [90, 3.6]]); const natural = LUM(T) * Math.max(0.6, Math.sin(Math.max(0, sunDeg) * rad)) + LUM(E); let k = target / Math.max(1e-7, natural) * (o.skyIntensity ?? 1);
  if (overcast) k *= 1 - 0.55 * amount;
  for (let i = 0; i < ray.length; i++) { ray[i] *= k; mie[i] *= k; }
  if (dusk > 0) for (let i = 0; i < ray.length; i += 3) { ray[i] *= 1 - 0.38 * dusk; ray[i + 1] *= 1 - 0.06 * dusk; ray[i + 2] *= 1 + 0.12 * dusk; } // ozone-blue hour
  for (let i = 0; i < ray.length; i += 3) { const m = (ray[i] + ray[i + 2]) * 0.5; if (ray[i + 1] > m) ray[i + 1] += (m - ray[i + 1]) * 0.7; } // the blue/orange transition is greenish in the raw solution; film and eyes render it neutral
  // colour of the direct light: transmittance, slightly desaturated like an adapted eye
  const tl = LUM(T) || 1; const desat = 0.2; const sc = new THREE.Color(T[0] / tl * (1 - desat) + desat, T[1] / tl * (1 - desat) + desat, T[2] / tl * (1 - desat) + desat); const mx = Math.max(sc.r, sc.g, sc.b); sc.multiplyScalar(1 / mx);
  let sunI = LUM(T) * k * mx * 0.98; if (sunDeg < 12) sunI = Math.max(sunI, curve(sunDeg, [[-1.5, 0], [0.5, 0.9], [4, 2.5], [12, 2.9]])); if (overcast) sunI *= 1 - 0.93 * smooth(0.2, 0.8, amount); if (lightIsMoon) { sc.setRGB(0.62, 0.76, 1); sunI = showMoon ? 0.22 : 0.04; if (overcast) sunI *= 0.2; }
  const skyAt = (el: number, az: number, out: V3): V3 => { const v = Math.sqrt(Math.max(0, el) / (Math.PI / 2)) * (A - 1), u = Math.abs(az) / Math.PI * (A - 1); const i = Math.min(A - 1, Math.round(u)), j = Math.min(A - 1, Math.round(v)); const nu = Math.cos(el) * Math.cos(az) * Math.cos(sunDeg * rad) + Math.sin(el) * Math.sin(sunDeg * rad), ph = miePhase(nu); for (let c = 0; c < 3; c++) out[c] = ray[(j * A + i) * 3 + c] + mie[(j * A + i) * 3 + c] * ph; return out; };
  const cityGlow = o.cityGlow ?? 0; const glow = new THREE.Vector3(1.0, 0.56, 0.3).multiplyScalar(cityGlow * 0.24 * smooth(2, -6, sunDeg)); const base = new THREE.Vector3(0.0032, 0.0062, 0.0145).multiplyScalar(night * (o.skyIntensity ?? 1) * 1.6);
  // horizon colour: away from the sun = base fog, toward the sun = extra lobe
  const hz: V3 = [0, 0, 0]; for (const az of [1.2, 1.7, 2.2, 2.7, 3.1]) { skyAt(0.045, az, a); for (let c = 0; c < 3; c++) hz[c] += a[c] / 5; } skyAt(0.05, 0.12, b); const toSun: V3 = [0, 0, 0]; for (let c = 0; c < 3; c++) toSun[c] = Math.max(0, Math.min(b[c], 6) - hz[c]);
  const fogC = new THREE.Color(hz[0] + glow.x * 0.8 + base.x * 2, hz[1] + glow.y * 0.8 + base.y * 2, hz[2] + glow.z * 0.8 + base.z * 2);
  { const m = (fogC.r + fogC.b) / 2; if (fogC.g > m) fogC.g += (m - fogC.g) * 0.7; }
  const zen = skyAt(1.1, 1.6, [0, 0, 0]); const greyL = LUM(E) * k / Math.PI + LUM(T) * k * Math.max(0, Math.sin(sunDeg * rad)) / Math.PI;
  const lumFog = () => LUM([fogC.r, fogC.g, fogC.b]);
  if (overcast) { const g = greyL * 1.05, w = smooth(0.2, 0.8, amount); fogC.lerp(new THREE.Color(g * 0.95, g, g * 1.06), w); for (let c = 0; c < 3; c++) toSun[c] *= 1 - w * 0.9; }
  if (o.horizon !== undefined) { const l = lumFog(), t = new THREE.Color(o.horizon), tlum = Math.max(1e-4, LUM([t.r, t.g, t.b])); t.multiplyScalar(l / tlum); fogC.lerp(t, 0.55); }
  if (o.fogColor !== undefined) fogC.set(o.fogColor);
  const fs = (o.fogSun ?? 1) * 0.9; FOG_A[0] = toSun[0] * fs; FOG_A[1] = toSun[1] * fs; FOG_A[2] = toSun[2] * fs; FOG_A[3] = 1 / (o.fogHeight ?? 350); FOG_B[0] = realSun.x; FOG_B[1] = Math.max(realSun.y, 0); FOG_B[2] = realSun.z; FOG_B[3] = o.fogBase ?? 0; const fl = Math.hypot(FOG_B[0], FOG_B[1], FOG_B[2]) || 1; FOG_B[0] /= fl; FOG_B[1] /= fl; FOG_B[2] /= fl;
  const density = o.fogDensity ?? (overcast ? 0.0011 : 0.00025 + 0.0001 * (o.turbidity ?? 2.2)); const fog = new THREE.FogExp2(0, density); fog.color.copy(fogC); scene.fog = fog;

  // clouds -------------------------------------------------------------------------------------------------------
  const cw = quality.level === 'low' ? 2048 : quality.level === 'medium' ? 3072 : 4096; const cloudRT = new THREE.WebGLRenderTarget(cw, cw / 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
  const Tc: V3 = [0, 0, 0]; atm.sunT(RG + (type === 'cirrus' ? 9 : 2.2), Math.sin(Math.max(sunDeg, -2.2) * rad), Tc); const cloudSun = new THREE.Vector3(Tc[0], Tc[1], Tc[2]).multiplyScalar(k * (overcast ? 1 + amount * 1.1 : 1)); const cl = LUM([cloudSun.x, cloudSun.y, cloudSun.z]); const cap = Math.max(sunI, 0.0001) * curve(sunDeg, [[0, 0.3], [5, 0.5], [12, 1]]); if (!overcast && cl > cap && sunDeg < 12) cloudSun.multiplyScalar(cap / cl); { const l = LUM([cloudSun.x, cloudSun.y, cloudSun.z]), d = overcast ? 1 : 0.04 + 0.42 * dusk; cloudSun.lerp(new THREE.Vector3(l, l, l), d).multiplyScalar(smooth(-7.5, -1.5, sunDeg)); } if (lightIsMoon && night > 0.5) cloudSun.set(0.62, 0.76, 1).multiplyScalar(showMoon ? 0.14 : 0.02);
  const cdir = lightIsMoon && night > 0.5 ? moonDir : dirOf(Math.max(sunDeg, 1.2), moonlit ? o.sunAzimuth + 150 : o.sunAzimuth);
  if (amount > 0.001) {
    const at = new THREE.Vector3(...zen).multiplyScalar(1.15).add(base), ab = new THREE.Vector3(hz[0], hz[1], hz[2]).multiplyScalar(0.55).addScaledVector(new THREE.Vector3(...zen), 0.35).add(base); if (overcast) { at.set(greyL * 0.97, greyL, greyL * 1.05).multiplyScalar(1.1); ab.copy(at).multiplyScalar(0.5); }
    const gt = noiseVolume(renderer); const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: CLOUD_FS, depthTest: false, depthWrite: false, uniforms: { tN: { value: gt }, sunDir: { value: cdir }, sunE: { value: cloudSun }, ambTop: { value: at }, ambBot: { value: ab }, haze: { value: new THREE.Vector3(fogC.r, fogC.g, fogC.b).lerp(at, 0.25) }, glow: { value: glow.clone().multiplyScalar(0.55) }, amount: { value: amount }, type: { value: overcast ? 2 : type === 'cirrus' ? 1 : 0 }, seed: { value: o.seed ?? 1 }, hB: { value: overcast ? 900 : 1300 }, hT: { value: overcast ? 2100 : 3900 } } });
    // tiled so that a single draw never blocks the GPU for long
    const n = 8; cloudRT.scissorTest = true; const W = cloudRT.width, H = cloudRT.height; for (let i = 0; i < n; i++) { cloudRT.scissor.set(W / n * i, 0, W / n, H); drawTo(renderer, m, cloudRT, 1, i < n - 1); } cloudRT.scissorTest = false;
  } else { const old = renderer.getRenderTarget(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(); renderer.setRenderTarget(cloudRT); renderer.setClearColor(0, 0); renderer.clear(); renderer.setClearColor(cc, ca); renderer.setRenderTarget(old); }

  // dome ----------------------------------------------------------------------------------------------------------
  const tRay = halfTex(ray, A, A), tMie = halfTex(mie, A, A); const gc = new THREE.Color(o.groundColor ?? 0x5c5a52); const skyE = LUM(E) * k; const gE = overcast ? greyL * 1.1 : (sunI * Math.max(0, sunDir.y) + skyE) / Math.PI; const groundRad = new THREE.Vector3(gc.r, gc.g, gc.b).multiplyScalar(gE * 0.85).add(glow.clone().multiplyScalar(0.12));
  const discCol = new THREE.Vector3(sc.r, sc.g, sc.b).multiplyScalar(sunDeg > -1.5 && !lightIsMoon ? (overcast ? 60 * (1 - amount) : curve(sunDeg, [[-1, 14], [2, 40], [8, 90], [20, 200]])) : 0);
  const u: Record<string, { value: any }> = { tRay: { value: tRay }, tMie: { value: tMie }, tCloud: { value: cloudRT.texture }, sunDir: { value: realSun }, sunDisc: { value: discCol }, moonDir: { value: moonDir }, moonCol: { value: new THREE.Vector3(1.25, 1.18, 1.05).multiplyScalar(1.5) }, glow: { value: glow }, fogBase: { value: fogC }, ground: { value: groundRad }, base: { value: base }, pmFogA: { value: FOG_A }, pmFogB: { value: FOG_B }, uPol: POLAR, stars: { value: (o.stars ?? (night > 0.4 ? 0.8 : 0)) * Math.max(0, night) * (1 - cityGlow * 0.88) }, cloudRot: { value: 0 }, hazeAmt: { value: Math.min(0.95, 0.55 + 0.08 * (o.turbidity ?? 2.2)) }, moonSize: { value: showMoon ? 0.0105 : 0 }, isEnv: { value: 1 }, gain: { value: 1 } };
  const domeMat = new THREE.ShaderMaterial({ vertexShader: DOME_VS, fragmentShader: DOME_FS, uniforms: u, side: THREE.DoubleSide, depthWrite: false, fog: false }); domeMat.name = 'sky';
  const sky = new THREE.Mesh(new THREE.IcosahedronGeometry(10, 3), domeMat); sky.frustumCulled = false; sky.renderOrder = 1000; sky.raycast = () => {}; sky.name = 'sky'; sky.userData.isSky = true;
  const es = new THREE.Scene(); es.add(sky); const pm = new THREE.PMREMGenerator(renderer); const oldS = renderer.shadowMap.autoUpdate; const envRT = pm.fromScene(es, 0, 0.1, 100); renderer.shadowMap.autoUpdate = oldS; pm.dispose(); u.isEnv.value = 0; scene.add(sky); scene.background = null;
  const env = envRT.texture; env.userData.shared = true; scene.environment = env; const envI = (o.envIntensity ?? 1); scene.environmentIntensity = envI;

  // sun -----------------------------------------------------------------------------------------------------------
  const sun = new Sun(); sun.color.copy(sc); sun.intensity = o.sunIntensity ?? sunI; sun.position.copy(sunDir).multiplyScalar(100); const sh = sun.shadow as unknown as SunShadow; const cast = o.shadows !== false && sun.intensity > 0.03; sun.castShadow = cast; const ms = Math.max(1024, Math.round(quality.shadowSize * 0.75 / 256) * 256); sh.mapSize.set(ms, ms); sh.range = o.shadowRange ?? 110; sh.normalBias = 1.9; sh.radius = overcast ? 0.16 : lightIsMoon ? 0.05 : 0.028; sun.name = 'sun'; scene.add(sun); sun.updateMatrixWorld(true); scene.userData.sun = sun;
  let t = 0, gone = false; const wind = (o.wind ?? 0.012) / 360;
  return {
    sun, sky, env, sunDir, sunColor: sc, fogColor: fogC,
    update(dt, focus) { t += dt; u.cloudRot.value = t * wind; void focus; },
    setWetness(v) { scene.environmentIntensity = envI * (1 + 0.15 * v); fog.density = density * (1 + 0.6 * v); },
    dispose() { if (gone) return; gone = true; scene.remove(sky, sun); sun.dispose(); sh.dispose(); sky.geometry.dispose(); domeMat.dispose(); tRay.dispose(); tMie.dispose(); cloudRT.dispose(); envRT.dispose(); if (scene.environment === env) scene.environment = null; FOG_A.fill(0); FOG_B.fill(0); },
  };
}
