// Local test harness for the Vite production bundle. No real Tauri commands.
import http from 'node:http';
import { readFileSync } from 'node:fs';
const root = new URL('../dist/',import.meta.url);
const stub = `
const params = new URLSearchParams(location.search);
const motion = params.get('mode') || 'visual';
localStorage.setItem('msm_force_motion_v1', params.has('reduced') ? '0' : '1');
const match = window.matchMedia.bind(window);
window.matchMedia = q => q.includes('prefers-reduced-motion') && params.has('reduced')
  ? {matches:true,addEventListener(){},removeEventListener(){}} : match(q);
window.__TAURI_INTERNALS__ = { invoke:async (name, args) => {
  if(name==='get_app_status') return {performanceMode: motion,database:{},system:{disks:[]},java:{}};
  if(name==='get_recent_events') return [];
  if(name==='list_server_instances') return [{record:{name:'Local preview',id:'demo',port:25565,engine:'fabric',minecraftVersion:'1.21.11'},runtime:{state:'online'}}];
  if(name==='scan_launchers') return {instances:[]};
  if(name==='browse_catalog') return {totalHits:12,hits:Array.from({length:12},(_,i)=>({
    title:'Sample '+i,projectId:'sample'+i,author:'Local',downloads:1200,description:'Local layout and pointer test'
  }))};
  throw Error('No desktop access in preview: '+name);
}};
`;
const server = http.createServer((req,res)=>{
  const path = req.url.split('?')[0];
  if (path==='/finish' && req.method==='POST') {res.end('ok'); server.close();return;}
  if(path==='/'){
    res.setHeader('Content-Type','text/html;charset=utf-8');
    res.end(readFileSync(new URL('index.html',root),'utf8').replace('<head>','<head><script>'+stub+'</script>'));
    return;
  }
  if(/^\/assets\/[a-zA-Z0-9_.-]+\.(js|css|woff2)$/.test(path)){
    const type = {js:'text/javascript',css:'text/css',woff2:'font/woff2'}[path.split('.').pop()];
    try{
      const data = readFileSync(new URL(path.slice(1),root));
      res.setHeader('Content-Type',type);
      res.end(data);
      return;
    }catch{}
  }
  res.writeHead(404);res.end();
});
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port));

