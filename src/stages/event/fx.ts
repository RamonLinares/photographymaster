/** Particles that live on the GPU: petals, confetti, sparks, fountain drops. State is one time uniform, so pausing and photographs stay exact. */
import * as THREE from 'three'; import type { Rng } from '../../core/rng';
export interface BurstOpts { n: number; life: number; /** seconds over which the emission is spread */ spread: number; size: [number, number]; colors: number[]; glow?: number; gravity?: number; drag?: number; flutter?: number; /** 0 = tumbling leaves, 1 = streaks along the flight, 2 = round soft dots */ kind: 0 | 1 | 2; floor?: number; loop?: boolean; additive?: boolean }
export class Burst {
  mesh: THREE.Mesh; t = 1e3; private u: Record<string, THREE.IUniform>; private p0: THREE.InstancedBufferAttribute; private v0: THREE.InstancedBufferAttribute;
  constructor(rng: Rng, public o: BurstOpts, src: (i: number, p: THREE.Vector3, v: THREE.Vector3) => void) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = o.n;
    const a = new Float32Array(o.n * 3), b = new Float32Array(o.n * 3), c = new Float32Array(o.n * 3), s = new Float32Array(o.n * 4), p = new THREE.Vector3(), v = new THREE.Vector3(), col = new THREE.Color();
    for (let i = 0; i < o.n; i++) { src(i, p, v); p.toArray(a, i * 3); v.toArray(b, i * 3); col.set(o.colors[i % o.colors.length]).toArray(c, i * 3); s.set([rng.next(), rng.next(), rng.next(), rng.range(0.7, 1.3)], i * 4); }
    this.p0 = new THREE.InstancedBufferAttribute(a, 3); this.v0 = new THREE.InstancedBufferAttribute(b, 3); g.setAttribute('p0', this.p0); g.setAttribute('v0', this.v0); g.setAttribute('col', new THREE.InstancedBufferAttribute(c, 3)); g.setAttribute('s', new THREE.InstancedBufferAttribute(s, 4));
    this.u = { t: { value: 0 }, life: { value: o.life }, spread: { value: o.spread }, size: { value: new THREE.Vector2(...o.size) }, G: { value: o.gravity ?? 9.8 }, k: { value: o.drag ?? 1 }, fl: { value: o.flutter ?? 0 }, floorY: { value: o.floor ?? 0.02 }, light: { value: new THREE.Color(1, 1, 1) }, glow: { value: o.glow ?? 0 }, off: { value: new THREE.Vector3() } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.DoubleSide, transparent: o.kind !== 0, depthWrite: o.kind === 0, premultipliedAlpha: true, blending: o.kind === 0 ? THREE.NoBlending : THREE.NormalBlending,
      vertexShader: `attribute vec3 p0,v0,col; attribute vec4 s; uniform float t,life,spread,G,k,fl,floorY; uniform vec2 size; uniform vec3 off; varying vec3 vC; varying vec2 vU; varying float vA,vS;
      vec3 at(float a){ float e=(1.-exp(-k*a))/k; vec3 p=p0+off+v0*e; p.y-=G/k*(a-e); p.x+=sin(a*(2.+s.y*2.)+s.x*6.3)*fl*min(a,1.); p.z+=cos(a*(1.7+s.z*2.)+s.y*6.3)*fl*min(a,1.); return p; }
      void main(){ float a=t-s.x*spread; ${o.loop ? 'a=mod(a,life);' : ''} float L=life*s.w; vA=(a<0.||a>L)?0.:1.; vec3 p=at(max(a,0.)); float rest=step(p.y,floorY); p.y=max(p.y,floorY+s.z*.012); vC=col; vU=position.xy+.5; vS=a/L; vec4 mv;
      ${o.kind === 0 ? `float r1=a*(3.+s.y*7.)+s.x*6.3,r2=a*(2.+s.z*5.)+s.y*6.3; if(rest>.5){r1=1.5708;r2=s.x*6.3;} vec3 q=vec3(position.xy*size*s.w,0.); q.yz=vec2(q.y*cos(r1),q.y*sin(r1)); q.xz=mat2(cos(r2),-sin(r2),sin(r2),cos(r2))*q.xz; vC*=.72+.28*abs(cos(r1)); mv=viewMatrix*vec4(p+q*vA,1.);`
        : o.kind === 1 ? `vec3 d=p-at(max(a-.018,0.)); vec4 h=viewMatrix*vec4(p,1.); vec3 dv=(viewMatrix*vec4(d,0.)).xyz; vec2 ax=length(dv.xy)>1e-5?normalize(dv.xy):vec2(0,1); float len=length(dv.xy)+size.y; h.xy+=ax*position.y*len+vec2(-ax.y,ax.x)*position.x*size.x; mv=h; vA*=(1.-vS)*(1.-rest);`
        : 'mv=viewMatrix*vec4(p,1.); mv.xy+=position.xy*size*s.w*(1.+vS); vA*=(1.-vS);'}
      gl_Position=projectionMatrix*mv; if(vA<=0.) gl_Position=vec4(2.,2.,2.,1.); }`,
      fragmentShader: `uniform vec3 light; uniform float glow; varying vec3 vC; varying vec2 vU; varying float vA,vS; void main(){ ${o.kind === 0 ? 'vec2 q=(vU-.5)*2.; ' + (o.flutter ? 'if(dot(q,q)>1.) discard; ' : '') + 'gl_FragColor=vec4(vC*(light+glow),1.);' : `vec2 q=(vU-.5)*2.; float f=${o.kind === 1 ? '(1.-q.x*q.x)*(1.-q.y*q.y)' : 'max(0.,1.-dot(q,q))'}*vA; gl_FragColor=vec4(vC*(light+glow)*f,${o.additive ? '0.' : 'f*.5'});`} }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.userData.noReflect = true; this.mesh.renderOrder = 8;
  }
  set light(c: THREE.Color) { this.u.light.value.copy(c); } setLight(r: number, g: number, b: number) { this.u.light.value.setRGB(r, g, b); }
  offset(v: THREE.Vector3) { this.u.off.value.copy(v); }
  fire() { this.t = 0; } stop() { this.t = 1e3; }
  update(dt: number, on = true) { this.t += dt; this.u.t.value = this.t; this.mesh.visible = on && (!!this.o.loop || this.t < this.o.spread + this.o.life * 1.3); }
}
