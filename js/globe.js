// Globe renderer, adapted from the AIR page of Eight: CPU sphere shading of an
// equirectangular texture, atmosphere glow, great-circle arcs with a travelling light.
const { sin, cos, atan2, asin, acos, sqrt, hypot, PI, min, max, floor, abs } = Math;
const tau = 2 * PI, rad = PI / 180, cl = (v, a, b) => min(b, max(a, v));

export function vec(lat, lng) {
  const a = lat * rad, b = lng * rad;
  return [cos(a) * sin(b), sin(a), cos(a) * cos(b)];
}

export class Globe {
  constructor(canvas, textureUrl) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.lon = 2.4; this.lat = 0.6; this.tLon = this.lon; this.tLat = this.lat;
    this.follow = true; this.pins = []; this.base = null; this.t = 0; this.flight = 0;
    this.dirty = true; this.ready = false; this.onPick = null;
    this.img = new Image();
    this.img.onload = () => {
      const w = this.img.width, h = this.img.height, o = document.createElement('canvas');
      o.width = w; o.height = h; const ct = o.getContext('2d'); ct.drawImage(this.img, 0, 0);
      this.rgb = ct.getImageData(0, 0, w, h).data; this.tw = w; this.th = h; this.ready = true; this.dirty = true;
    };
    this.img.src = textureUrl;
    this.sph = document.createElement('canvas'); this.sg = this.sph.getContext('2d');
    this.resize(); new ResizeObserver(() => this.resize()).observe(canvas);
    this.bindPointer();
    const loop = now => { this.frame(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  resize() {
    const r = this.c.getBoundingClientRect(), dpr = min(2, devicePixelRatio || 1);
    this.W = max(1, r.width); this.H = max(1, r.height); this.dpr = dpr;
    this.c.width = Math.round(this.W * dpr); this.c.height = Math.round(this.H * dpr);
    this.R = min(this.W, this.H) * 0.40; this.cx = this.W / 2; this.cy = this.H * 0.53;
    const S = min(720, Math.round(this.R * 2 * dpr)); // shading resolution
    if (S !== this.S) { this.S = S; this.sph.width = this.sph.height = S; this.buf = this.sg.createImageData(S, S); }
    this.stars = null; this.dirty = true;
  }

  setPins(pins, baseIndex) { // pins: [{lat,lng,label}]
    this.pins = pins.map(p => ({ ...p, v: vec(p.lat, p.lng) })); this.base = baseIndex;
    const s = [0, 0, 0]; this.pins.forEach(p => p.v.forEach((x, i) => s[i] += x));
    if (hypot(...s) > 1e-3) { this.tLon = atan2(s[0], s[2]); this.tLat = atan2(s[1], hypot(s[0], s[2])); }
    this.follow = true; this.flight = 0;
  }

  shade() {
    const { S, buf, rgb, tw: w, th: h } = this, d = buf.data, cs = cos(this.lat), sn = sin(this.lat), half = S / 2, lon = this.lon;
    for (let y = 0; y < S; y++) {
      const ny = (half - 0.5 - y) / half, rr = 1 - ny * ny;
      for (let x = 0; x < S; x++) {
        const nx = (x + 0.5 - half) / half, z2 = rr - nx * nx, j = 4 * (y * S + x);
        if (z2 < 0) { d[j + 3] = 0; continue; }
        const z = sqrt(z2), yl = ny * cs + z * sn;
        let xx = (atan2(nx, z * cs - ny * sn) + lon) / tau + 0.5; xx -= floor(xx);
        const yy = 0.5 - asin(cl(yl, -1, 1)) / PI;
        const k = 4 * (cl(floor(yy * h), 0, h - 1) * w + floor(xx * w)), light = (1 - z) ** 5;
        d[j] = rgb[k] + light * 65; d[j + 1] = rgb[k + 1] + light * 178; d[j + 2] = rgb[k + 2] + light * 240; d[j + 3] = 255;
      }
    }
    this.sg.putImageData(buf, 0, 0);
  }

  // screen position of unit vector v lifted by factor lift (0 = surface)
  project(v, lift = 0) {
    const [x, y, z] = v, { lon, lat, R, cx, cy } = this, a = z * cos(lon) + x * sin(lon), r = R * (1 + 0.46 * lift);
    return [cx + r * (x * cos(lon) - z * sin(lon)), cy - r * (y * cos(lat) - a * sin(lat)) - R * 0.297 * lift, a * cos(lat) + y * sin(lat)];
  }

  drawStars(g) {
    if (!this.stars) {
      const o = document.createElement('canvas'); o.width = this.c.width; o.height = this.c.height;
      const sg = o.getContext('2d'), rnd = k => abs(sin(k * 381.73) * 43758.5453) % 1;
      sg.fillStyle = '#020715'; sg.fillRect(0, 0, o.width, o.height); sg.fillStyle = '#bcdcff';
      const n = Math.round(this.W * this.H / 900);
      for (let i = 0; i < n; i++) { sg.globalAlpha = 0.35 + 0.65 * rnd(i + 7); sg.beginPath(); sg.arc(rnd(i) * o.width, rnd(i + 421) * o.height, (0.25 + rnd(i + 80)) * this.dpr * 0.8, 0, tau); sg.fill(); }
      this.stars = o;
    }
    g.drawImage(this.stars, 0, 0, this.W, this.H);
  }

  frame(now) {
    const dt = min(0.06, max(0.001, (now - (this.prev || now)) / 1000)); this.prev = now; this.t += dt; this.flight += dt * 0.4;
    if (this.follow) {
      const dl = atan2(sin(this.tLon - this.lon), cos(this.tLon - this.lon)), dla = this.tLat - this.lat;
      if (abs(dl) + abs(dla) > 1e-4) { this.lon += dl * 0.085; this.lat += dla * 0.085; this.dirty = true; }
    }
    if (this.ready && this.dirty) { this.shade(); this.dirty = false; }
    const g = this.g; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.lineCap = 'round';
    this.drawStars(g);
    const { cx, cy, R } = this;
    g.save(); g.shadowColor = '#007fff'; g.shadowBlur = 42 * R / 310; g.fillStyle = '#60d8ff'; g.beginPath(); g.arc(cx, cy, R + 2, 0, tau); g.fill(); g.restore();
    if (this.ready) g.drawImage(this.sph, cx - R, cy - R, R * 2, R * 2);
    else { g.fillStyle = '#0a1a3a'; g.beginPath(); g.arc(cx, cy, R, 0, tau); g.fill(); }
    this.drawArcs(g); this.drawPins(g);
  }

  drawArcs(g) {
    const B = this.pins[this.base]; if (!B) return;
    g.save(); g.shadowColor = '#ff9416'; g.shadowBlur = 14 * this.R / 310;
    this.pins.forEach((P, idx) => {
      if (idx === this.base) return;
      const A = B.v, C = P.v, ang = acos(cl(A[0] * C[0] + A[1] * C[1] + A[2] * C[2], -1, 1)); if (ang < 1e-3) return;
      const pt = u => { const s = sin(ang), v = A.map((a, i) => (a * sin((1 - u) * ang) + C[i] * sin(u * ang)) / s); return this.project(v, sin(u * PI) * min(1, ang / 1.2 + 0.25)); };
      let last = pt(0); const head = (this.flight + idx * 0.37) % 1;
      for (let i = 1; i <= 90; i++) {
        const u = i / 90, p = pt(u);
        if (p[2] > -0.05 && last[2] > -0.05) {
          const lit = u < head && u > head - 0.35;
          g.strokeStyle = lit ? '#fff6c1' : '#f4993d'; g.lineWidth = (lit ? 3.2 : 1.8) * max(0.7, this.R / 310) * 1.2;
          g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke();
        }
        last = p;
      }
    });
    g.restore();
  }

  drawPins(g) {
    const s = max(0.75, this.R / 260);
    this.pins.forEach((P, idx) => {
      const [x, y, z] = this.project(P.v); if (z <= 0) return;
      const isBase = idx === this.base;
      g.fillStyle = isBase ? '#baff2788' : '#ffbf4688'; g.beginPath(); g.arc(x, y, (8 + 5 * sin(5 * this.t)) * s, 0, tau); g.fill();
      g.fillStyle = 'white'; g.beginPath(); g.arc(x, y, 4.5 * s, 0, tau); g.fill();
      g.font = `bold ${Math.round(15 * s)}px system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 4; g.strokeStyle = '#020715cc'; g.strokeText(P.label, x, y - 20 * s);
      g.fillStyle = isBase ? '#e9ffb8' : 'white'; g.fillText(P.label, x, y - 20 * s);
    });
  }

  // inverse projection: screen point -> lat/lng, or null if off the globe
  unproject(px, py) {
    const nx = (px - this.cx) / this.R, ny = (this.cy - py) / this.R, z2 = 1 - nx * nx - ny * ny; if (z2 < 0) return null;
    const z = sqrt(z2), cs = cos(this.lat), sn = sin(this.lat);
    const lat = asin(cl(ny * cs + z * sn, -1, 1)) / rad;
    let lng = (atan2(nx, z * cs - ny * sn) + this.lon) / rad; lng = ((lng + 540) % 360) - 180;
    return { lat, lng };
  }

  bindPointer() {
    const c = this.c; let down = null, last = null, moved = 0;
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); down = last = [e.offsetX, e.offsetY]; moved = 0; });
    c.addEventListener('pointermove', e => {
      if (!down) return; const p = [e.offsetX, e.offsetY], dx = p[0] - last[0], dy = p[1] - last[1]; moved += abs(dx) + abs(dy);
      if (moved > 6) { this.follow = false; this.lon -= dx * 1.6 / this.R; this.lat = cl(this.lat + dy * 1.3 / this.R, -1.5, 1.5); this.dirty = true; }
      last = p;
    });
    const end = e => {
      if (!down) return;
      if (moved <= 6 && this.onPick) { const ll = this.unproject(e.offsetX, e.offsetY); if (ll) this.onPick(ll); }
      down = null;
    };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', () => down = null);
  }
}
