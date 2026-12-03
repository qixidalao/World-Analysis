/* 内置“俄罗斯方块”脚本站点示例
 *
 * 这是解析器/站点示例，不是 App 功能页。
 * 首页返回一个入口，详情页通过通用 detail.embed 在 sandbox iframe 中运行游戏。
 * offline:true：不需要网络，也不会访问任何站点。
 */
const SITE = 'https://tetris-demo.invalid';

const GAME_HTML = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
*{box-sizing:border-box}html,body{margin:0;height:100%;background:#0b1118;color:#e8f1ff;font:14px -apple-system,"Microsoft YaHei",sans-serif;overflow:hidden}
.wrap{height:100%;display:flex;flex-direction:column;align-items:center;padding:8px 10px;touch-action:none}
.hud{width:100%;max-width:320px;display:flex;gap:6px;margin-bottom:6px}
.hud div{flex:1;text-align:center;background:#111b27;border:1px solid #26384c;border-radius:9px;padding:4px}
.hud b{display:block;color:#55f7d2;font:700 16px ui-monospace,monospace}.hud span{font-size:10px;color:#8ca3bd}
.stage{position:relative;width:min(300px,78vw);aspect-ratio:1/2;background:#070c12;border:1px solid #26384c;border-radius:10px;overflow:hidden}
canvas{display:block;width:100%;height:100%}
.over{position:absolute;inset:0;display:flex;flex-direction:column;gap:7px;align-items:center;justify-content:center;background:#05090ee6;text-align:center;padding:14px}
.over.hide{display:none}.over b{font-size:19px;color:#ff7456}.over span{font-size:11px;color:#9db0c6}
button{border:1px solid #2b4057;background:#172332;color:#e8f1ff;border-radius:8px;padding:9px 12px;font:600 13px inherit}
button.pri{background:#ff7456;border-color:#ff7456;color:#111}
.keys{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px;width:min(300px,78vw)}
.keys button{height:34px;padding:0;font-size:12px}
</style></head><body><div class="wrap">
<div class="hud"><div><b id="s">0</b><span>分数</span></div><div><b id="l">0</b><span>消行</span></div><div><b id="b">0</b><span>最高</span></div></div>
<div class="stage"><canvas id="c" width="300" height="600"></canvas><div class="over" id="o"><b>俄罗斯方块</b><span>脚本站点示例 · 本地运行</span><button class="pri" id="go">开始游戏</button></div></div>
<div class="keys"><button data-k="left">←</button><button data-k="rot">↻</button><button data-k="right">→</button>
<button data-k="down">↓</button><button class="pri" data-k="drop">落下</button><button data-k="pause">暂停</button></div>
</div><script>
(function(){
var C=10,R=20,S=[['I',[[1,1,1,1]]],['O',[[1,1],[1,1]]],['T',[[0,1,0],[1,1,1]]],['S',[[0,1,1],[1,1,0]]],['Z',[[1,1,0],[0,1,1]]],['J',[[1,0,0],[1,1,1]]],['L',[[0,0,1],[1,1,1]]]];
var K={I:'#55f7d2',O:'#ffd166',T:'#c77dff',S:'#7bdff2',Z:'#ff6b6b',J:'#5b8cff',L:'#ff9f43'};
var cv=document.getElementById('c'),cx=cv.getContext('2d'),SE=cv.width/C;
var over=document.getElementById('o'),go=document.getElementById('go'),sEl=document.getElementById('s'),lEl=document.getElementById('l'),bEl=document.getElementById('b');
var board,cur,score,lines,running,paused,drop,acc,last,raf=0,best=0;
try{best=parseInt(localStorage.getItem('tetris.best'),10)||0}catch(e){}
bEl.textContent=best;
function empty(){var a=[];for(var y=0;y<R;y++){a.push(Array(C).fill(0))}return a}
function pick(){var q=S[Math.floor(Math.random()*S.length)];return{k:q[0],m:q[1].map(function(r){return r.slice()}),x:3,y:0}}
function cell(x,y,col,a){cx.globalAlpha=a==null?1:a;cx.fillStyle=col;cx.fillRect(Math.round(x*SE+1),Math.round(y*SE+1),Math.ceil(SE-2),Math.ceil(SE-2));cx.globalAlpha=1}
function draw(){cx.clearRect(0,0,cv.width,cv.height);cx.fillStyle='#070c12';cx.fillRect(0,0,cv.width,cv.height);cx.strokeStyle='#ffffff10';for(var x=1;x<C;x++){cx.beginPath();cx.moveTo(x*SE,0);cx.lineTo(x*SE,cv.height);cx.stroke()}for(var y=1;y<R;y++){cx.beginPath();cx.moveTo(0,y*SE);cx.lineTo(cv.width,y*SE);cx.stroke()}for(var yy=0;yy<R;yy++)for(var xx=0;xx<C;xx++)if(board[yy][xx])cell(xx,yy,board[yy][xx]);if(cur){var g=gy();cur.m.forEach(function(row,dy){row.forEach(function(v,dx){if(v)cell(cur.x+dx,g+dy,K[cur.k],.16)})});cur.m.forEach(function(row,dy){row.forEach(function(v,dx){if(v)cell(cur.x+dx,cur.y+dy,K[cur.k])})})}}
function hit(p,dx,dy,m){var a=m||p.m;for(var y=0;y<a.length;y++)for(var x=0;x<a[y].length;x++){if(!a[y][x])continue;var nx=p.x+x+(dx||0),ny=p.y+y+(dy||0);if(nx<0||nx>=C||ny>=R)return true;if(ny>=0&&board[ny][nx])return true}return false}
function gy(){var y=cur.y;while(!hit({x:cur.x,y:y,m:cur.m},0,1))y++;return y}
function merge(){cur.m.forEach(function(row,y){row.forEach(function(v,x){if(v)board[cur.y+y][cur.x+x]=K[cur.k]})});var n=0;for(var y=R-1;y>=0;y--){if(board[y].every(Boolean)){board.splice(y,1);board.unshift(Array(C).fill(0));n++;y++}}if(n){lines+=n;score+=[0,100,300,500,800][n]||0;drop=Math.max(120,620-lines*22);if(score>best){best=score;try{localStorage.setItem('tetris.best',best)}catch(e){}}sEl.textContent=score;lEl.textContent=lines;bEl.textContent=best}cur=next();if(hit(cur,0,0)){running=false;over.classList.remove('hide');over.innerHTML='<b>游戏结束</b><span>分数 '+score+' · 最高 '+best+'</span><button class="pri" id="again">再来一局</button>';document.getElementById('again').onclick=start}}
function next(){return pick()}
function tick(){if(!running||paused)return;if(!hit(cur,0,1))cur.y++;else merge();draw()}
function move(d){if(!running||paused)return;if(!hit(cur,d,0)){cur.x+=d;draw()}}
function rot(){if(!running||paused)return;var moved=false;var m=cur.m[0].map(function(_,i){return cur.m.map(function(r){return r[i]}).reverse()});[0,-1,1,-2,2].forEach(function(d){if(!moved&&!hit(cur,d,0,m)){cur.x+=d;cur.m=m;moved=true;draw()}})}
function soft(){if(!running||paused)return;if(!hit(cur,0,1))cur.y++;else merge();draw()}
function hard(){if(!running||paused)return;while(!hit(cur,0,1))cur.y++;merge();draw()}
function loop(t){raf=requestAnimationFrame(loop);if(!running||paused){last=t;return}if(!last)last=t;acc+=t-last;last=t;if(acc>=drop){acc=0;tick()}}
function start(){board=empty();cur=pick();score=0;lines=0;drop=620;acc=0;last=0;running=true;paused=false;sEl.textContent=0;lEl.textContent=0;over.classList.add('hide');draw();if(!raf)raf=requestAnimationFrame(loop)}
function pause(){if(!running)return;paused=!paused;over.classList.toggle('hide',!paused);if(paused){over.innerHTML='<b>已暂停</b><span>点击继续</span><button class="pri" id="resume">继续</button>';document.getElementById('resume').onclick=pause}last=0}
go.onclick=start;
document.querySelectorAll('[data-k]').forEach(function(b){b.onclick=function(){var k=b.getAttribute('data-k');if(k==='left')move(-1);else if(k==='right')move(1);else if(k==='rot')rot();else if(k==='down')soft();else if(k==='drop')hard();else if(k==='pause')pause()}});
document.addEventListener('keydown',function(e){if(e.key==='ArrowLeft'){e.preventDefault();move(-1)}else if(e.key==='ArrowRight'){e.preventDefault();move(1)}else if(e.key==='ArrowDown'){e.preventDefault();soft()}else if(e.key==='ArrowUp'){e.preventDefault();rot()}else if(e.code==='Space'){e.preventDefault();hard()}else if(e.key==='p'||e.key==='P'){pause()}});
board=empty();cur=pick();score=0;lines=0;drop=620;draw();
})();
</script></body></html>`;

export default {
  name: '俄罗斯方块示例',
  icon: '🧩',
  site: SITE,
  group: '示例',
  offline: true,

  home() { return SITE + '/'; },

  parse(url) {
    if (String(url || '').replace(/\/+$/, '') === SITE) return {
      type: 'home',
      blocks: [
        { type: 'banner', kicker: 'PARSER DEMO', title: '俄罗斯方块', desc: '脚本站点示例，不是 App 内置功能' },
        { type: 'callout', kind: 'info', text: '详情页通过通用 detail.embed 在 sandbox iframe 中运行本地游戏。' },
        { type: 'button', text: '开始游戏', url: SITE + '/play', style: 'pri' }
      ]
    };
    return {
      type: 'detail',
      detail: {
        kind: 'doc',
        title: '俄罗斯方块 · 脚本站点示例',
        content: '',
        chapters: [],
        embed: { html: GAME_HTML, height: '82vh' }
      }
    };
  }
};
