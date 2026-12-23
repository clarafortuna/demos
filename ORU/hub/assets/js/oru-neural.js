/* The animated neural-network banner background.

   Lifted out of the inline page scripts so every page that shows the banner
   runs the same code instead of its own copy. It guards on #oru-neural, so
   loading it on a page without the canvas costs nothing.

   initiatives.html and intake.html still carry their own inline copy; folding
   them onto this file is follow-up, tracked on ORURCT1-69. */
(() => {
          if (!document.querySelector('#oru-neural')) return;
          'use strict';
          const canvas = document.querySelector('#oru-neural');
          const hero = canvas.closest('.oru-neural-hero');
          const ctx = canvas.getContext('2d', {alpha: true});
          if (!ctx) return;
          const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          // Stable seeded layout: every page load retains the same neural geometry.
          let seed = 284176;
          const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
          const clusters = [
            {x: .105, y: .28, rx: .155, ry: .31, count: 27},
            {x: .165, y: .80, rx: .16, ry: .24, count: 18},
            {x: .885, y: .27, rx: .15, ry: .30, count: 27},
            {x: .832, y: .78, rx: .16, ry: .22, count: 19},
            {x: .50, y: -.070, rx: .27, ry: .16, count: 10},
            {x: .53, y: 1.055, rx: .26, ry: .14, count: 9}
          ];
          const nodes = [];
          clusters.forEach((c, group) => {
            for (let i = 0; i < c.count; i++) {
              const a = rand() * Math.PI * 2;
              const radius = Math.sqrt(rand());
              nodes.push({
                group,
                x: Math.max(-.02, Math.min(1.02, c.x + Math.cos(a) * radius * c.rx)),
                y: Math.max(-.07, Math.min(1.07, c.y + Math.sin(a) * radius * c.ry)),
                phase: rand() * Math.PI * 2,
                rate: .45 + rand() * .5,
                size: 1.15 + rand() * 1.25,
                warm: rand() < .24,
                dx: 2.0 + rand() * 4.5,
                dy: 2.0 + rand() * 4.0,
              });
            }
          });
        
          const edges = [];
          const seen = new Set();
          nodes.forEach((n, i) => {
            const nearest = nodes.map((m, j) => {
              const dx = (m.x - n.x) * 1894;
              const dy = (m.y - n.y) * 568;
              return {j, d: Math.hypot(dx, dy)};
            }).filter(q => q.j !== i && q.d < 174)
              .sort((a, b) => a.d - b.d).slice(0, 3 + (i % 3 === 0 ? 1 : 0));
            nearest.forEach(({j, d}) => {
              const key = Math.min(i,j) + ':' + Math.max(i,j);
              if (!seen.has(key) && (nodes[j].group === n.group || d < 92)) {
                seen.add(key);
                edges.push({a:i, b:j, phase:rand() * 7, warm:rand() < .18});
              }
            });
          });
        
          const signalEdges = edges.filter((e, i) => i % 22 === 0 && nodes[e.a].group < 4);
          let w = 1, h = 1, animationId = 0, lastFrame = -Infinity;
          const twoPi = Math.PI * 2;
          const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
          const smoothstep = (low, high, n) => {
            const t = clamp((n - low)/(high - low), 0, 1);
            return t*t*(3 - 2*t);
          };
          const visibility = (x, y) => {
            // Reserve generous quiet space for the centered headline and description.
            const distance = Math.hypot((x - .5)/.36, (y - .5)/.57);
            return .10 + .90 * smoothstep(.42, 1.05, distance);
          };
          const point = (n, t) => ({
            x: n.x * w + Math.sin(t * n.rate * .58 + n.phase) * n.dx,
            y: n.y * h + Math.cos(t * n.rate * .47 + n.phase) * n.dy
          });
          const control = (a, b, phase) => {
            const dx = b.x - a.x, dy = b.y - a.y;
            const curve = Math.sin(phase) * 7;
            const len = Math.max(1, Math.hypot(dx,dy));
            return {x:(a.x+b.x)/2 - dy/len*curve, y:(a.y+b.y)/2 + dx/len*curve};
          };
          function paint(timeSeconds) {
            ctx.clearRect(0,0,w,h);
            const positions = nodes.map(n => point(n,timeSeconds));
            const softBreath = .89 + .11 * Math.sin(timeSeconds * .19);
            // Hairline links: subtle, slow-moving, translucent neuron topology.
            edges.forEach(e => {
              const a = positions[e.a], b = positions[e.b];
              const midX = (a.x+b.x)/(2*w), midY=(a.y+b.y)/(2*h);
              const fade = visibility(midX,midY);
              const opacity = (e.warm ? .23 : .20) * fade * softBreath;
              const c = control(a,b,e.phase);
              ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.quadraticCurveTo(c.x,c.y,b.x,b.y);
              ctx.strokeStyle = e.warm ? `rgba(214,100,48,${opacity})` : `rgba(137,107,96,${opacity})`;
              ctx.lineWidth = .82;
              ctx.stroke();
            });
            // Sparse migrating signals. A point takes ~17 seconds to traverse a connection.
            signalEdges.forEach((e,i) => {
              const a = positions[e.a], b = positions[e.b], c = control(a,b,e.phase);
              const progress = ((timeSeconds / (15.5 + i % 4 * 2.4)) + i * .31) % 1;
              const fadeInOut = Math.sin(Math.PI*progress) ** 2;
              const X = (1-progress)*(1-progress)*a.x + 2*(1-progress)*progress*c.x + progress*progress*b.x;
              const Y = (1-progress)*(1-progress)*a.y + 2*(1-progress)*progress*c.y + progress*progress*b.y;
              const intensity = fadeInOut * visibility(X/w,Y/h);
              if (intensity < .01) return;
              const glow = ctx.createRadialGradient(X,Y,0,X,Y,12);
              glow.addColorStop(0,`rgba(218,100,42,${.24*intensity})`);
              glow.addColorStop(.32,`rgba(218,100,42,${.09*intensity})`);
              glow.addColorStop(1,'rgba(218,100,42,0)');
              ctx.beginPath(); ctx.arc(X,Y,12,0,twoPi); ctx.fillStyle=glow; ctx.fill();
              ctx.beginPath(); ctx.arc(X,Y,1.65,0,twoPi);
              ctx.fillStyle=`rgba(205,91,42,${.42*intensity})`; ctx.fill();
            });
            // Nodes glow very softly and breathe out of phase from one another.
            nodes.forEach((n,i) => {
              const p = positions[i];
              const fade = visibility(p.x/w,p.y/h);
              const pulse = .80 + .20 * Math.sin(timeSeconds * .3 + n.phase);
              const alpha = (n.warm ? .42 : .32) * fade * pulse;
              if (n.warm && i % 3 === 0) {
                const g=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,10);
                g.addColorStop(0,`rgba(222,112,63,${alpha*.22})`);
                g.addColorStop(1,'rgba(222,112,63,0)');
                ctx.beginPath();ctx.arc(p.x,p.y,10,0,twoPi);ctx.fillStyle=g;ctx.fill();
              }
              ctx.beginPath(); ctx.arc(p.x,p.y,n.size,0,twoPi);
              ctx.fillStyle = n.warm ? `rgba(204,100,55,${alpha})` : `rgba(130,100,90,${alpha})`;
              ctx.fill();
              if (i % 17 === 0) {
                ctx.beginPath(); ctx.arc(p.x,p.y,n.size+3,0,twoPi);
                ctx.strokeStyle=`rgba(197,115,79,${alpha*.20})`;
                ctx.lineWidth=.7;ctx.stroke();
              }
            });
          }
          function tick(ms) {
            animationId = requestAnimationFrame(tick);
            if (ms-lastFrame < 32) return;
            lastFrame = ms;
            paint(ms/1000);
          }
          function resize() {
            const b = hero.getBoundingClientRect();
            w=b.width; h=b.height;
            const dpr=Math.min(window.devicePixelRatio || 1,2);
            canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr);
            ctx.setTransform(dpr,0,0,dpr,0,0);
            paint(4.5);
          }
          const observer = new ResizeObserver(resize);
          observer.observe(hero);
          resize();
          if (!reducedMotion) animationId=requestAnimationFrame(tick);
          document.addEventListener('visibilitychange', () => {
            if (reducedMotion) return;
            cancelAnimationFrame(animationId);
            if (!document.hidden) {lastFrame=-Infinity; animationId=requestAnimationFrame(tick);}
          });
        })();
