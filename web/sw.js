const CACHE="nutridesk-web-static-5";
const shell=["./","./app.mjs","./visual.mjs","./ui.mjs","./workspace.mjs","./credentials.mjs","./record-view.mjs",
    "./sync-client.mjs","./clinical.mjs","./flows.mjs","./guided.mjs","./print.mjs",
    "./growth.mjs","./specialties.mjs","./import-center.mjs","./who-lms.json","./pdf-file.mjs","./xlsx-worker.mjs",
    "./portal.html","./portal.webmanifest","./portal-app.mjs","./portal-vault.mjs","./portal-domain.mjs","./portal-clinic.mjs", "./app.css","./theme.css","./manifest.webmanifest","./icon-192.png","./icon-512.png"];
const assets=new Set(shell.map(file=>new URL(file,self.registration.scope).href));

self.addEventListener("install", event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([...assets]))));
self.addEventListener("activate", event=>event.waitUntil(caches.keys().then(keys=>Promise.all(
    keys.filter(key=>key.startsWith("nutridesk-web-static-")&&key!==CACHE).map(key=>caches.delete(key))
)).then(()=>self.clients.claim())));
self.addEventListener("fetch", event=>{
    if (event.request.method!=="GET" || !assets.has(event.request.url)) return;
    event.respondWith(fetch(event.request).catch(async ()=>{
        return await (await caches.open(CACHE)).match(event.request.url) || Response.error();
    }));
});
