// Particle effects of the game's memorial lobbies (effects-*.json next to each manifest), drawn between the layers of the Spine scene.
// The data are exported Unity particle systems: simulated here in their local 3D space, then projected by `matrix` onto a bone.
(() => {
  const MAX_ALIVE = 400, MAX_PREWARM = 10, STEP = 1 / 20, VIEW_HEIGHT = 2048, FLOATS = 8;
  const DEG = Math.PI / 180, rand = (a = 0, b = 1) => a + Math.random() * (b - a), lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  // Keys are [time, value, tangent in, tangent out]; an infinite tangent (exported as 1e9) is a step.
  function curve(k, t) {
    const n = k.length;
    if (t <= k[0]) return k[1];
    if (t >= k[n - 4]) return k[n - 3];
    let i = 4;
    while (k[i] < t) i += 4;
    const h = k[i] - k[i - 4], out = k[i - 1], into = k[i + 2];
    if (Math.abs(out) > 1e6 || Math.abs(into) > 1e6) return k[i - 3];
    const u = (t - k[i - 4]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * k[i - 3] + (u3 - 2 * u2 + u) * h * out + (3 * u2 - 2 * u3) * k[i + 1] + (u3 - u2) * h * into;
  }

  // A Unity MinMaxCurve: constant, random between two constants, curve, or random between two curves.
  function value(v, t, r) {
    if (typeof v === "number") return v;
    if (!v) return 0;
    if (!v.curve) return lerp(v.min, v.max, r);
    const top = curve(v.curve, t);
    return v.scale * (v.minCurve ? lerp(curve(v.minCurve, t), top, r) : top);
  }

  function track(keys, stride, t, out, fixed) {
    const n = keys.length;
    let i = 0;
    while (i < n - stride && keys[i] < t) i += stride;
    if (fixed || i === 0 || t >= keys[i]) { for (let c = 1; c < stride; c++) out.push(keys[i + c]); return; }
    const u = (t - keys[i - stride]) / (keys[i] - keys[i - stride] || 1);
    for (let c = 1; c < stride; c++) out.push(lerp(keys[i - stride + c], keys[i + c], u));
  }
  const gradient = (g, t) => { const out = []; track(g.colors, 4, t, out, g.fixed); track(g.alphas, 2, t, out, g.fixed); return out; };
  const mix4 = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
  function color(c, t, r) {
    if (!c) return [1, 1, 1, 1];
    if (c.color) return c.color;
    if (c.colors) return mix4(c.colors[0], c.colors[1], r);
    if (c.randomGradient) return gradient(c.randomGradient, r);
    if (c.gradient) return gradient(c.gradient, t);
    return mix4(gradient(c.gradients[0], t), gradient(c.gradients[1], t), r);
  }

  // Unity turns around Z, then X, then Y.
  function turn([x, y, z], [rx, ry, rz]) {
    let c = Math.cos(rz), s = Math.sin(rz);
    [x, y] = [x * c - y * s, x * s + y * c];
    c = Math.cos(rx); s = Math.sin(rx);
    [y, z] = [y * c - z * s, y * s + z * c];
    c = Math.cos(ry); s = Math.sin(ry);
    return [x * c + z * s, y, -x * s + z * c];
  }

  // Where a particle starts and which way it flies: shape numbers are Unity's ParticleSystemShapeType.
  function birth(s) {
    if (!s) return { pos: [0, 0, 0], dir: [0, 0, 1] };
    const a = rand(0, s.arc) * DEG, ca = Math.cos(a), sa = Math.sin(a), within = (power) => Math.pow(rand(Math.pow(1 - s.radiusThickness, power), 1), 1 / power);
    let pos = [0, 0, 0], dir = [0, 0, 1];
    if (s.type === 0 || s.type === 2) {
      const z = rand(s.type ? 0 : -1, 1), q = Math.sqrt(1 - z * z), r = s.radius * within(3);
      dir = [ca * q, sa * q, z];
      pos = dir.map((v) => v * r);
    } else if (s.type === 4 || s.type === 8) {
      const q = within(2), tilt = s.angle * DEG * q, r = s.radius * q, along = s.type === 8 ? rand(0, s.length) : 0;
      dir = [ca * Math.sin(tilt), sa * Math.sin(tilt), Math.cos(tilt)];
      pos = [ca * r + dir[0] * along, sa * r + dir[1] * along, dir[2] * along];
    } else if (s.type === 10) {
      const r = s.radius * within(2);
      dir = [ca, sa, 0];
      pos = [ca * r, sa * r, 0];
    } else if (s.type === 12) {
      dir = [0, 1, 0];
      pos = [rand(-1, 1) * s.radius, 0, 0];
    } else {
      pos = [rand(-0.5, 0.5), rand(-0.5, 0.5), s.type === 18 ? 0 : rand(-0.5, 0.5)];
    }
    const angles = s.rotation.map((v) => v * DEG);
    if (s.randomDirection) {
      const z = rand(-1, 1), w = rand(0, 2 * Math.PI), q = Math.sqrt(1 - z * z);
      dir = [Math.cos(w) * q, Math.sin(w) * q, z].map((v, i) => lerp(dir[i], v, s.randomDirection));
    }
    pos = turn(pos.map((v, i) => v * s.scale[i]), angles).map((v, i) => v + s.position[i] + (s.randomPosition ? rand(-1, 1) * s.randomPosition : 0));
    return { pos, dir: turn(dir, angles) };
  }

  const toLocal = (m, v) => [0, 3, 6].map((i) => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]);
  const norm = (v) => Math.hypot(v[0], v[1], v[2]);
  const boneScale = (b) => Math.sqrt(Math.abs(b.a * b.d - b.b * b.c));
  const restScale = (b) => (b ? Math.sqrt(Math.abs(b.data.scaleX * b.data.scaleY)) * restScale(b.parent) : 1);

  const VERTEX = `attribute vec2 aPos; attribute vec2 aUv; attribute vec4 aColor;
    uniform mat3 projectionMatrix; uniform mat3 translationMatrix; varying vec2 vUv; varying vec4 vColor;
    void main() { gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aPos, 1.0)).xy, 0.0, 1.0); vUv = aUv; vColor = aColor; }`;
  // The game multiplies and adds light in linear colour. On this gamma-encoded canvas, screening the encoded light comes within a few
  // percent of that sum. Brightness above 1 is the game's glow and only whitens the core here.
  const FRAGMENT = `precision mediump float; varying vec2 vUv; varying vec4 vColor;
    uniform sampler2D uTexture; uniform sampler2D uMask; uniform vec4 uTint; uniform float uAdd;
    void main() {
      vec4 t = texture2D(uTexture, vUv);
      vec3 light = pow(t.rgb * vColor.rgb, vec3(2.2)) * uTint.rgb;
      float a = clamp(t.a * uTint.a * vColor.a * texture2D(uMask, vUv).r, 0.0, 1.0);
      gl_FragColor = uAdd > 0.5 ? vec4(min(pow(light * a, vec3(1.0 / 2.2)), 1.0), 0.0) : vec4(min(pow(light, vec3(1.0 / 2.2)), 1.0) * a, a);
    }`;
  let program = null;

  class Effect {
    constructor(data, spine, material, meshes, textures) {
      const p = data.particles, r = p?.renderer;
      Object.assign(this, { data, p, spine, bone: data.bone ? spine.skeleton.findBone(data.bone) : null, alive: [], clock: 0, debt: 0, cycle: -1, on: false });
      this.rest = this.bone ? restScale(this.bone) : 1;
      this.shape = r ? (r.mode === "mesh" ? meshes[r.meshes[0]] : null) : meshes[data.mesh.mesh];
      this.flat = Boolean(this.shape) || r?.alignment === "local";
      this.quad = this.shape || { positions: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: [0, 1, 2, 0, 2, 3], colors: null };
      this.max = p ? Math.min(p.maxParticles, MAX_ALIVE) : 1;
      this.unit = p ? [0, 3].map((i) => 1 / (norm(p.worldToLocal.slice(i, i + 3)) || 1)) : [1, 1];
      const verts = this.quad.positions.length / 3, count = this.quad.indices.length, index = new Uint16Array(this.max * count);
      for (let i = 0; i < this.max; i++) for (let k = 0; k < count; k++) index[i * count + k] = i * verts + this.quad.indices[k];
      this.verts = verts;
      this.count = count;
      this.array = new Float32Array(this.max * verts * FLOATS);
      this.buffer = new PIXI.Buffer(this.array, false, false);
      const geometry = new PIXI.Geometry(), bytes = FLOATS * 4;
      geometry.addAttribute("aPos", this.buffer, 2, false, PIXI.TYPES.FLOAT, bytes, 0)
        .addAttribute("aUv", this.buffer, 2, false, PIXI.TYPES.FLOAT, bytes, 8)
        .addAttribute("aColor", this.buffer, 4, false, PIXI.TYPES.FLOAT, bytes, 16)
        .addIndex(new PIXI.Buffer(index, true, true));
      const main = material.textures._Texture || material.textures._Tex_Main || material.textures._BaseMap || Object.values(material.textures)[0];
      const mask = material.textures._Tex_Mask;
      // Light on black: by the shader's name, by its blend factors (destination ONE), or because the picture has no transparency at all.
      const additive = /Add/.test(material.shader) || material.floats._DstBlend === 1 || Boolean(main.opaque);
      this.uv = [main.scale[0] || 1, main.scale[1] || 1, main.offset[0], main.offset[1]];
      program ||= PIXI.Program.from(VERTEX, FRAGMENT, "lobby-fx");
      const shader = new PIXI.Shader(program, {
        uTexture: textures.get(main.texture), uMask: mask ? textures.get(mask.texture) : PIXI.Texture.WHITE.baseTexture,
        uTint: new Float32Array(material.colors._Color || material.colors._MainColor || material.colors._BaseColor || [1, 1, 1, 1]), uAdd: additive ? 1 : 0,
      });
      const state = PIXI.State.for2d();
      state.blendMode = additive ? PIXI.BLEND_MODES.SCREEN : PIXI.BLEND_MODES.NORMAL;
      this.mesh = new PIXI.Mesh(geometry, shader, state, PIXI.DRAW_MODES.TRIANGLES);
      this.mesh.eventMode = "none";
    }

    // Rows of the 3D-to-scene projection, in the coordinates of the Spine scene (y down).
    project() {
      const m = this.data.matrix, b = this.bone;
      if (!b) return [m[0], m[1], m[2], m[3], -m[4], -m[5], -m[6], -m[7]];
      const out = [];
      for (let i = 0; i < 4; i++) { out[i] = b.a * m[i] + b.b * m[i + 4]; out[i + 4] = b.c * m[i] + b.d * m[i + 4]; }
      out[3] += b.worldX;
      out[7] += b.worldY;
      return out;
    }

    spawn(age) {
      if (this.alive.length >= this.max) return;
      const s = this.p.start, t = (this.clock / this.p.duration) % 1, { pos, dir } = birth(this.p.shape), speed = value(s.speed, t, rand()), size = value(s.size, t, rand());
      const spin = s.rotation3D ? s.rotation3D.map((v) => value(v, t, rand())) : [0, 0];
      const angle = value(s.rotation, t, rand());
      this.alive.push({
        pos, v: dir.map((d) => d * speed), age: 0, life: Math.max(0.01, value(s.lifetime, t, rand())), w: size, h: s.sizeY === null ? size : value(s.sizeY, t, rand()),
        spin: [spin[0], spin[1], angle * (Math.random() < s.flipRotation ? -1 : 1)], tint: color(s.color, t, rand()), gravity: value(s.gravity, t, rand()),
        r: Array.from({ length: 12 }, () => Math.random()), at: this.p.worldSpace ? this.project() : null, moved: [0, 0, 0],
      });
      if (age > 0) this.move(this.alive[this.alive.length - 1], age);
    }

    emit(dt) {
      const p = this.p, from = this.clock, to = from + dt, active = p.looping || from < p.duration;
      this.clock = to;
      if (!active || !p.emission) return;
      this.debt += value(p.emission.rate, (from / p.duration) % 1, Math.random()) * dt;
      while (this.debt >= 1) { this.debt--; this.spawn(Math.random() * dt); }
      const round = Math.floor(from / p.duration), start = round * p.duration;
      if (round !== this.cycle) { this.cycle = round; this.fired = p.emission.bursts.map(() => 0); }
      p.emission.bursts.forEach((b, i) => {
        while ((!b.cycles || this.fired[i] < b.cycles) && start + b.time + this.fired[i] * b.interval <= to && b.time + this.fired[i] * b.interval < p.duration) {
          this.fired[i]++;
          if (Math.random() <= (b.probability ?? 1)) for (let k = Math.round(value(b.count, 0, Math.random())); k > 0; k--) this.spawn(0);
        }
      });
    }

    move(q, dt) {
      const p = this.p, t = clamp01(q.age / q.life), { velocity: vel, force, limitVelocity: limit } = p;
      q.age += dt;
      if (q.gravity) toLocal(p.worldToLocal, [0, -9.81 * q.gravity * dt, 0]).forEach((v, i) => { q.v[i] += v; });
      if (force) {
        const f = [value(force.x, t, q.r[0]), value(force.y, t, q.r[1]), value(force.z, t, q.r[2])];
        (force.world ? toLocal(p.worldToLocal, f) : f).forEach((v, i) => { q.v[i] += v * dt; });
      }
      if (limit) {
        const now = norm(q.v), top = Math.max(0, value(limit.speed, t, q.r[3]));
        if (now > top) { const k = lerp(1, top / now, 1 - Math.pow(1 - Math.min(limit.dampen, 0.9999), dt * 30)); q.v = q.v.map((v) => v * k); }
      }
      let go = [...q.v];
      if (vel) {
        const v = [value(vel.x, t, q.r[4]), value(vel.y, t, q.r[5]), value(vel.z, t, q.r[6])], add = vel.world ? toLocal(p.worldToLocal, v) : v;
        const from = q.pos.map((c, i) => c - vel.offset[i]), [ox, oy, oz] = vel.orbital.map((o, i) => value(o, t, q.r[7 + i])), out = value(vel.radial, t, q.r[10]) / (norm(from) || 1);
        const round = [oy * from[2] - oz * from[1], oz * from[0] - ox * from[2], ox * from[1] - oy * from[0]], k = value(vel.speedModifier, t, q.r[11]);
        go = go.map((c, i) => (c + add[i] + round[i] + from[i] * out) * k);
      }
      q.moved = go;
      q.pos = q.pos.map((c, i) => c + go[i] * dt);
      if (p.rotation) q.spin[2] += value(p.rotation, t, q.r[3]) * dt;
    }

    advance(seconds) {
      let dt = seconds * this.p.simulationSpeed;
      while (dt > 1e-6) {
        const step = Math.min(dt, STEP);
        for (const q of this.alive) this.move(q, step);
        // A ring buffer keeps its particles until newer ones need the room.
        if (!this.p.ringBuffer) this.alive = this.alive.filter((q) => q.age < q.life);
        this.emit(step);
        dt -= step;
      }
    }

    switch(on) {
      if (on === this.on) return;
      this.on = on;
      Object.assign(this, { alive: [], clock: 0, debt: 0, cycle: -1 });
      if (!on || !this.p) return;
      if (this.p.prewarm && this.p.looping) {
        const l = this.p.start.lifetime, longest = typeof l === "number" ? l : l.curve ? l.scale : Math.max(l.min, l.max);
        this.advance(Math.min(MAX_PREWARM, Math.max(longest, this.p.duration)) / (this.p.simulationSpeed || 1));
      } else this.wait = this.p.startDelay || 0;
    }

    frame(q) {
      const s = this.p.textureSheet;
      if (!s) return [0, 0, 1, 1];
      const t = clamp01(q.age / q.life), total = s.row === null ? s.tilesX * s.tilesY : s.tilesX;
      const at = Math.floor((((value(s.startFrame, 0, q.r[0]) + value(s.frame, (t * s.cycles) % 1 || (t && s.cycles ? 1 : 0), q.r[1])) % 1.0001) * total)) % total;
      const col = at % s.tilesX, row = s.row === null ? Math.floor(at / s.tilesX) : s.row;
      return [col / s.tilesX, row / s.tilesY, 1 / s.tilesX, 1 / s.tilesY];
    }

    write() {
      const { positions, uvs, colors } = this.quad, now = this.project(), grow = this.bone ? boneScale(this.bone) / (this.rest || 1) : 1, out = this.array, still = !this.p;
      let o = 0;
      for (const q of still ? [{ pos: [0, 0, 0], spin: [0, 0, 0] }] : this.alive) {
        const m = q.at || now, t = still ? 0 : clamp01(q.age / q.life), p = this.p, sx = p?.size ? value(p.size.x, t, q.r[2]) : 1, sy = p?.size?.y ? value(p.size.y, t, q.r[2]) : sx;
        const tint = still ? [1, 1, 1, 1] : color(p.color, t, q.r[5]).map((v, i) => v * q.tint[i]), [u0, v0, du, dv] = still ? [0, 0, 1, 1] : this.frame(q);
        const w = still ? 1 : q.w * sx, h = still ? 1 : q.h * sy, cx = m[0] * q.pos[0] + m[1] * q.pos[1] + m[2] * q.pos[2] + m[3], cy = m[4] * q.pos[0] + m[5] * q.pos[1] + m[6] * q.pos[2] + m[7];
        let ax, ay, bx, by;
        if (!this.flat) {
          const top = p.renderer.maxSize * VIEW_HEIGHT;
          let pw = Math.min(w * this.unit[0] * grow, top) * Math.cos(q.spin[1]), ph = Math.min(h * this.unit[1] * grow, top) * Math.cos(q.spin[0]), a = q.spin[2];
          if (p.renderer.mode === "stretched") {
            const vx = m[0] * q.moved[0] + m[1] * q.moved[1] + m[2] * q.moved[2], vy = m[4] * q.moved[0] + m[5] * q.moved[1] + m[6] * q.moved[2];
            a = Math.atan2(vy, vx);
            pw = pw * Math.abs(p.renderer.lengthScale) + Math.hypot(vx, vy) * p.renderer.velocityScale;
          }
          [ax, ay, bx, by] = [Math.cos(a) * pw, Math.sin(a) * pw, Math.sin(a) * ph, -Math.cos(a) * ph];
        }
        for (let i = 0; i < this.verts; i++) {
          const px = positions[i * 3], py = positions[i * 3 + 1];
          if (this.flat) {
            const [x, y, z] = turn([px * w, py * h, positions[i * 3 + 2] * w], q.spin);
            out[o] = cx + m[0] * x + m[1] * y + m[2] * z;
            out[o + 1] = cy + m[4] * x + m[5] * y + m[6] * z;
          } else { out[o] = cx + ax * px + bx * py; out[o + 1] = cy + ay * px + by * py; }
          out[o + 2] = (u0 + uvs[i * 2] * du) * this.uv[0] + this.uv[2];
          out[o + 3] = (v0 + (1 - uvs[i * 2 + 1]) * dv) * this.uv[1] - this.uv[3];
          for (let c = 0; c < 4; c++) out[o + 4 + c] = tint[c] * (colors ? colors[i * 4 + c] : 1);
          o += FLOATS;
        }
      }
      this.mesh.size = (still ? 1 : this.alive.length) * this.count;
      this.mesh.visible = this.mesh.size > 0;
      if (this.mesh.visible) this.buffer.update();
    }

    update(seconds) {
      if (!this.on || !this.spine.renderable) { this.mesh.visible = false; return; }
      if (this.wait > 0) this.wait -= seconds;
      else if (this.p) this.advance(seconds);
      this.write();
    }
  }

  // The layers of all rigs and the effects share one draw order; an effect becomes a child of the rig it is drawn right after.
  function place(effect, rigs, layerZ) {
    let best = null;
    for (const rig of rigs) {
      const layers = [...(rig.skelConfig.layers || [{ order: rig.skelConfig.order ?? 0 }])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      layers.forEach((l, i) => { if (l.order < effect.data.order && (!best || l.order >= best.order)) best = { rig, order: l.order, i }; });
    }
    const host = best?.rig || rigs[0];
    effect.mesh.zIndex = (best ? best.i + 1 : 0) * layerZ - 1 + effect.data.order * 1e-3;
    host.spineInstance.sortableChildren = true;
    host.spineInstance.addChild(effect.mesh);
    effect.host = host.spineInstance;
  }

  // Loads the effects of a lobby. `update` gets the time in the intro; Infinity means there is none and every switch is in its last position.
  async function load({ base, file, rigs, layerZ, isStale }) {
    const res = await fetch(`${base}/${file}`);
    if (!res.ok) throw new Error(`Effects HTTP ${res.status}`);
    const data = await res.json(), textures = new Map(), byName = new Map(rigs.map((r) => [r.skelConfig.name?.toLowerCase(), r.spineInstance]));
    const drawn = data.effects.map((e, i) => ({ e, i, material: data.materials[e.particles ? e.particles.renderer.material : e.mesh?.material] })).filter(({ e, material }) => material && Object.keys(material.textures).length && (e.active || data.switches.some((s) => data.effects[s.effect] === e)));
    const images = new Map(drawn.flatMap(({ material }) => Object.values(material.textures).map((t) => [t.texture, t])));
    await Promise.all([...images].map(async ([name, t]) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error(`Effect texture failed: ${name}`)); img.src = `${base}/${name}`; });
      textures.set(name, new PIXI.BaseTexture(img, { alphaMode: PIXI.ALPHA_MODES.NPM, wrapMode: t.clamp ? PIXI.WRAP_MODES.CLAMP : PIXI.WRAP_MODES.REPEAT, mipmap: PIXI.MIPMAP_MODES.ON }));
    }));
    const destroyTextures = () => textures.forEach((t) => t.destroy());
    if (isStale()) { destroyTextures(); return null; }
    const effects = drawn.map(({ e, i, material }) => {
      const effect = new Effect(e, byName.get(e.skeleton?.toLowerCase()) || rigs[0].spineInstance, material, data.meshes, textures);
      effect.keys = data.switches.filter((s) => s.effect === i).flatMap((s) => s.keys);
      place(effect, rigs, layerZ);
      return effect;
    });
    return {
      update(seconds, time) {
        for (const effect of effects) {
          effect.switch((effect.keys.findLast((k) => k.time <= time) || effect.data).active);
          if (effect.host !== effect.spine) {
            const { position: a, scale: s } = effect.spine, { position: b, scale: h } = effect.host;
            effect.mesh.scale.set(s.x / h.x, s.y / h.y);
            effect.mesh.position.set((a.x - b.x) / h.x, (a.y - b.y) / h.y);
          }
          effect.update(seconds);
        }
      },
      stats: () => ({ effects: effects.length, on: effects.filter((e) => e.on).length, alive: effects.reduce((n, e) => n + (e.on ? e.alive.length : 0), 0) }),
      destroy() {
        for (const { mesh } of effects) { mesh.parent?.removeChild(mesh); mesh.geometry.destroy(); mesh.destroy(); }
        destroyTextures();
      },
    };
  }

  window.LobbyFx = { load, _test: { curve, value, gradient, turn, birth } };
})();
