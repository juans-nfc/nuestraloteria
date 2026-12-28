// The winner's celebration: fireworks and confetti on a canvas, behind the winner's name.
const COLORS = ['#ffc21a', '#ff7fb0', '#35d0c0', '#ffffff', '#f3722c', '#7fd06b', '#6db7ff'];
// Seconds from the start of party.mp3 when a firework bangs, so what you see matches what you hear
export const BANGS = [0.8, 2.15, 2.7, 3.9, 5.8, 6.4, 7.1, 7.7, 8.3, 8.8, 9.2];
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pick = a => a[Math.random() * a.length | 0];

export function fireworks(box, seconds) {
  if (calm()) return () => {};
  const cv = document.createElement('canvas'), g = cv.getContext('2d'); box.prepend(cv);
  let w, h, raf, last = performance.now(), sparks = [], rockets = [], paper = [], next = 0, alive = true;
  const start = last;
  const size = () => { w = cv.width = box.clientWidth; h = cv.height = box.clientHeight; };
  size(); addEventListener('resize', size);
  // Rockets leave .6 s early and burst exactly on the bang
  const shots = BANGS.flatMap((t, i) => [t, t + .12, ...(i % 3 ? [] : [t + .28])]);
  for (let t = 10; t < seconds; t += .75) shots.push(t);
  shots.sort((a, b) => a - b);
  const launch = at => rockets.push({ at, x: w * (.1 + Math.random() * .8), y: h * (.1 + Math.random() * .36), c: pick(COLORS) });
  const burst = r => {
    const n = Math.min(90, 40 + w / 16 | 0), two = pick(COLORS), ring = Math.random() < .35, v = Math.min(w, h) * (.42 + Math.random() * .3);
    for (let i = 0; i < n && sparks.length < 900; i++) {
      const a = i / n * 6.283 + Math.random() * .1, s = v * (ring ? .9 + Math.random() * .1 : Math.sqrt(Math.random()));
      sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, fade: .55 + Math.random() * .4, c: i % 3 ? r.c : two });
    }
  };
  for (let i = 0; i < Math.min(110, w / 7); i++) paper.push({ x: Math.random() * w, y: -Math.random() * h * 1.4 - 20, v: h * (.2 + Math.random() * .22), r: Math.random() * 6, s: 2 + Math.random() * 4, z: 6 + Math.random() * 8, c: pick(COLORS) });
  const frame = now => {
    if (!alive) return;
    const dt = Math.min(.05, (now - last) / 1000), t = (now - start) / 1000; last = now;
    while (next < shots.length && shots[next] - .6 <= t) launch(shots[next++]);
    // Fading instead of clearing leaves the trails
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = `rgba(0,0,0,${Math.min(1, dt * 9)})`; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    rockets = rockets.filter(r => {
      const p = 1 - (r.at - t) / .6; if (p >= 1) { burst(r); return false; }
      g.fillStyle = '#ffe9a8'; g.fillRect(r.x - 2, h - (h - r.y) * (1 - (1 - p) ** 2), 4, 12); return true;
    });
    const drag = Math.exp(-1.9 * dt), dot = Math.max(3, w / 330);
    sparks = sparks.filter(s => {
      s.vx *= drag; s.vy = s.vy * drag + h * .16 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.life -= s.fade * dt; if (s.life <= 0) return false;
      g.globalAlpha = Math.min(1, s.life * 1.6); g.fillStyle = s.c; const d = dot * (.5 + s.life * .7); g.fillRect(s.x - d / 2, s.y - d / 2, d, d); return true;
    });
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    paper = paper.filter(p => {
      p.y += p.v * dt; p.r += p.s * dt; p.x += Math.sin(p.r) * 26 * dt; if (p.y > h + 20) { if (t > seconds - 3) return false; p.y = -20; p.x = Math.random() * w; }
      if (p.y > -20) { g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.z / 2, -p.z * .7 * Math.cos(p.r), p.z, p.z * 1.4 * Math.cos(p.r)); g.restore(); } return true;
    });
    if (t > seconds && !sparks.length && !paper.length && !rockets.length) return stop();
    raf = requestAnimationFrame(frame);
  };
  const stop = () => { alive = false; cancelAnimationFrame(raf); removeEventListener('resize', size); cv.remove(); };
  raf = requestAnimationFrame(frame);
  return stop;
}
