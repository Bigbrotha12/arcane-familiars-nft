import {
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  CanvasTexture,
  SRGBColorSpace,
  DoubleSide,
  type Texture,
} from 'three';

export interface TitleProps {
  readonly root: Group;
  setVisible(visible: boolean): void;
  update(
    time: number,
    bfX: number,
    bfY: number,
    bfZ: number,
    bfVisible: boolean,
    sleeperX: number,
    sleeperY: number,
    sleeperZ: number,
    sleeperYaw: number,
    sleepAmount: number
  ): void;
}

function makeZTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.font = '900 98px "Fredoka", "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 18;
  ctx.strokeStyle = '#241c47';
  ctx.strokeText('z', 64, 68);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('z', 64, 68);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createTitleProps(): TitleProps {
  const root = new Group();
  root.name = 'title-props';

  const bfGeo = new PlaneGeometry(1, 1, 1, 1);
  const bfMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: 0.95 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSize;
      varying vec2 vLocal;
      varying float vFlap;
      void main() {
        vec4 center = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float flap = 0.25 + 0.75 * abs(sin(uTime * 13.0 + 0.7));
        vFlap = flap;
        vec3 wp = center.xyz + camRight * (position.x * uSize * 1.25 * flap) + camUp * (position.y * uSize);
        vLocal = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vLocal;
      varying float vFlap;
      void main() {
        vec2 p = vLocal;
        vec2 q = vec2(abs(p.x), p.y);
        float upper = 1.0 - length((q - vec2(0.5, 0.34)) / vec2(0.48, 0.56));
        float lower = 1.0 - length((q - vec2(0.38, -0.46)) / vec2(0.34, 0.44));
        float wing = max(upper, lower);
        float body = 1.0 - length(vec2(p.x / 0.11, (p.y + 0.02) / 0.62));
        float shape = smoothstep(0.0, 0.06, max(wing, body));
        if (shape < 0.35) discard;
        vec3 c = upper > lower ? vec3(1.0, 0.24, 0.6) : vec3(1.0, 0.72, 0.12);
        c = mix(c, vec3(1.0, 0.95, 0.8), smoothstep(0.62, 0.7, wing));
        c = mix(vec3(0.05, 0.03, 0.14), c, smoothstep(0.16, 0.22, wing));
        c = mix(c, vec3(0.05, 0.03, 0.14), smoothstep(0.0, 0.1, body));
        c *= 0.85 + 0.2 * vFlap;
        gl_FragColor = vec4(c, shape);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const butterfly = new Mesh(bfGeo, bfMat);
  butterfly.frustumCulled = false;
  butterfly.renderOrder = 8;
  root.add(butterfly);

  const zTex = makeZTexture();
  const zSprites: Sprite[] = [];
  const zMats: SpriteMaterial[] = [];
  for (let i = 0; i < 3; i++) {
    const mat = new SpriteMaterial({
      map: zTex,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      opacity: 0,
    });
    const sprite = new Sprite(mat);
    sprite.visible = false;
    sprite.renderOrder = 7;
    root.add(sprite);
    zSprites.push(sprite);
    zMats.push(mat);
  }

  const api: TitleProps = {
    root,
    setVisible(visible: boolean): void {
      root.visible = visible;
    },
    update(
      time: number,
      bfX: number,
      bfY: number,
      bfZ: number,
      bfVisible: boolean,
      sleeperX: number,
      sleeperY: number,
      sleeperZ: number,
      sleeperYaw: number,
      sleepAmount: number
    ): void {
      bfMat.uniforms.uTime!.value = time;
      butterfly.position.set(bfX, bfY, bfZ);
      butterfly.visible = bfVisible;
      if (root.visible === false) return;

      if (sleepAmount <= 0.03) {
        for (let i = 0; i < 3; i++) if (zSprites[i]!.visible) zSprites[i]!.visible = false;
        return;
      }
      const cycle = 2.6;
      const fx = Math.sin(sleeperYaw);
      const fz = Math.cos(sleeperYaw);
      for (let i = 0; i < 3; i++) {
        const p = (time / cycle + i / 3) % 1;
        const fade = Math.pow(Math.sin(p * Math.PI), 0.7);
        const alpha = fade * sleepAmount;
        const sprite = zSprites[i]!;
        const mat = zMats[i]!;
        if (alpha < 0.02) {
          sprite.visible = false;
          continue;
        }
        sprite.visible = true;
        const sway = Math.sin(p * 5.2 + i * 2.1) * 0.08;
        sprite.position.set(
          sleeperX + fx * 0.12 + 0.12 + p * 0.45 + sway,
          sleeperY + 0.85 + p * 1.3,
          sleeperZ + fz * 0.12 + 0.2 + Math.cos(p * 4.4 + i * 1.7) * 0.06
        );
        const sc = 0.55 + p * 0.36;
        sprite.scale.set(sc, sc, 1);
        mat.opacity = Math.min(1, alpha * 1.15);
      }
    },
  };
  return api;
}
