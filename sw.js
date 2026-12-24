const CACHE='tyaara-app-v139';
const SHELL=['./','./index.html','./styles.css','./styles-v137.css?v=137','./styles-v138.css?v=138','./styles-v139.css?v=139','./app-v103.js?v=137','./manifest.webmanifest','./icon.svg'];
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(SHELL);await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(key=>(key.startsWith('tyaara-shell-')||key.startsWith('tyaara-app-v'))&&key!==CACHE).map(key=>caches.delete(key)));await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
 const path=new URL(event.request.url).pathname;
 const critical=event.request.mode==='navigate'||/\/(app(?:-v\d+)?\.js|index\.html)$/.test(path)||/\/styles(?:-v\d+)?\.css$/.test(path);
 if(critical){
  event.respondWith((async()=>{const cache=await caches.open(CACHE);try{const response=await fetch(event.request,{cache:'no-store'});if(response&&response.ok)await cache.put(event.request,response.clone());return response;}catch(error){const cached=await cache.match(event.request,{ignoreSearch:true});if(cached)return cached;throw error;}})());
 }else{
  event.respondWith((async()=>{const cached=await caches.match(event.request,{ignoreSearch:true});return cached||fetch(event.request)})());
 }
});