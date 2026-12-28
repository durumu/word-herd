import fs from 'node:fs'
const dest='fixture/wordherd'
fs.cpSync('public', dest, {recursive:true})
const html=fs.readFileSync('public/index.html','utf8')
fs.writeFileSync(dest+'/index.html',html.replace('<head>',`<head>
<script>
if(location.search) document.documentElement.classList.add('fixed')
</script>
<style>
.fixed .edge {position:fixed;inset:0 0 auto;height:max(12px,var(--header-inset));background:var(--ink);pointer-events:none;z-index:1}
.fixed.word-herd body::before {content:none}
.fixed.word-herd body {padding-top:max(12px,var(--header-inset))}
</style>`).replace('<body>','<body><div class="edge"></div>'))
fs.writeFileSync(dest+'/main.mjs',`
const standalone=!!navigator.standalone
function measure() {
  const status={standalone,innerHeight,innerWidth,top:getComputedStyle(document.body).paddingTop,edge:getComputedStyle(document.querySelector('.edge')).height,fixed:!!location.search}
  fetch('/measurement?'+new URLSearchParams(status))
}
measure()
if(standalone && !location.search) setTimeout(()=>location.replace('/wordherd/?fixed'),5500)
localStorage.setItem("herd-HERD","test")
history.replaceState(null,'','/wordherd/j/herd')
class Mock {
  readyState=1
  constructor(){ setTimeout(()=>this.onopen(),20) }
  send(json) {
    if(json==='ping')return
    if(JSON.parse(json).type==='join') setTimeout(()=>this.onmessage({data:JSON.stringify({
      game:1,room:'HERD',stage:'playing',round:0,seconds:60,serverNow:Date.now(),
      players:['Presley','Clide','Maya','B Bop','Lily','Harry','Mimi'].map((name,id)=>({name,id:String(id),words:[],rows:[],pending:'',solved:false}))
    })}),10)
  }
  close(){}
}
window.WebSocket=Mock
import('./bundle.mjs')
`)
fs.renameSync(dest+'/main.mjs',dest+'/bootstrap.mjs')
fs.copyFileSync('public/main.mjs',dest+'/bundle.mjs')
fs.renameSync(dest+'/bootstrap.mjs',dest+'/main.mjs')
