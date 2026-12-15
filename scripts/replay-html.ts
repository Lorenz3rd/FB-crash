import type { PlayResult } from '../src/sim';

/** A self-contained top-down 2D replay page (a debug view until the 3D view exists). */
export function replayHtml(title: string, result: PlayResult): string {
  const data = JSON.stringify({ frames: result.frames, events: result.events, kind: result.kind, yards: result.yards });
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${title}</title>
<style>
body{font-family:system-ui,sans-serif;background:#1d2a1d;color:#eee;margin:16px}
canvas{background:#3f8f3f;border-radius:6px;display:block}
#log{font:13px monospace;white-space:pre;margin-top:8px}
button{font-size:14px;margin-right:6px}
</style></head><body>
<h3>${title}</h3>
<div><button id="play">Play</button><button id="restart">Restart</button>
<label>Speed <select id="spd"><option>0.25</option><option>0.5</option><option selected>1</option><option>2</option></select></label>
<span id="time"></span></div>
<canvas id="c" width="1100" height="460"></canvas>
<div id="log"></div>
<script>
const D=${data};
const c=document.getElementById('c'),g=c.getContext('2d');
const F=D.frames, xs=F.flatMap(f=>f.players.map(p=>p.x));
const minX=Math.floor(Math.min(...xs))-3, maxX=Math.ceil(Math.max(...xs))+3;
// Same scale in both directions so bodies keep their true size and spacing.
const ys=F.flatMap(f=>f.players.map(p=>p.y));
const minY=Math.max(0,Math.floor(Math.min(...ys))-3), maxY=Math.min(40,Math.ceil(Math.max(...ys))+3);
const sx=Math.min(1100/(maxX-minX), 620/(maxY-minY)), sy=sx;
c.width=Math.ceil((maxX-minX)*sx); c.height=Math.ceil((maxY-minY)*sy);
const X=x=>(x-minX)*sx, Y=y=>(y-minY)*sy;
let i=0,playing=false,acc=0,last=0;
function draw(){
  const f=F[Math.min(i,F.length-1)];
  g.clearRect(0,0,c.width,c.height);
  g.strokeStyle='rgba(255,255,255,.35)';g.lineWidth=1;
  for(let yl=Math.ceil(minX/5)*5;yl<=maxX;yl+=5){g.beginPath();g.moveTo(X(yl),0);g.lineTo(X(yl),c.height);g.stroke();
    g.fillStyle='rgba(255,255,255,.6)';g.font='11px sans-serif';g.fillText(yl,X(yl)+2,12);}
  const los=F[0].players.find(p=>p.slot==='C').x+0.6;
  g.strokeStyle='#4af';g.lineWidth=2;g.beginPath();g.moveTo(X(los),0);g.lineTo(X(los),c.height);g.stroke();
  for(const p of f.players){
    g.fillStyle=p.side==='off'?'#f4d03f':'#e74c3c';
    g.beginPath();g.arc(X(p.x),Y(p.y),0.5*sx,0,7);g.fill();
    if(p.engaged){g.strokeStyle='#fff';g.lineWidth=2;g.stroke();}
    g.fillStyle='#000';g.font='bold '+Math.max(7,Math.round(sx*0.38))+'px sans-serif';g.textAlign='center';g.fillText(p.slot,X(p.x),Y(p.y)+Math.round(sx*0.14));
  }
  const b=f.ball;g.fillStyle='rgba(0,0,0,.3)';g.beginPath();g.ellipse(X(b.x),Y(b.y),5,3,0,0,7);g.fill();
  g.fillStyle='#8b4513';g.beginPath();g.ellipse(X(b.x),Y(b.y)-b.z*5,6,4,0,0,7);g.fill();
  g.textAlign='left';
  document.getElementById('time').textContent=' t='+f.t.toFixed(2)+'s';
  document.getElementById('log').textContent=D.events.filter(e=>e.t<=f.t+1e-6).map(e=>e.t.toFixed(2)+'s  '+e.text).join('\\n')+
    (i>=F.length-1?'\\n\\nResult: '+D.kind+', '+D.yards+' yards':'');
}
function tick(ts){if(!playing)return;const dt=(ts-last)/1000;last=ts;acc+=dt*Number(document.getElementById('spd').value);
  while(acc>=0.05&&i<F.length-1){acc-=0.05;i++;}draw();if(i<F.length-1)requestAnimationFrame(tick);else playing=false;}
document.getElementById('play').onclick=()=>{if(i>=F.length-1)i=0;playing=true;last=performance.now();requestAnimationFrame(tick);};
document.getElementById('restart').onclick=()=>{i=0;acc=0;draw();};
draw();
</script></body></html>`;
}
