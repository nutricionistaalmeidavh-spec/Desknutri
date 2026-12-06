import {withPatientPortal} from "./portal.mjs";
import {withAtomicSync} from "./atomic-sync.mjs";

const mime={html:"text/html; charset=utf-8",css:"text/css; charset=utf-8",mjs:"application/javascript; charset=utf-8",
    js:"application/javascript; charset=utf-8",json:"application/json; charset=utf-8",png:"image/png",
    txt:"text/plain; charset=utf-8",webmanifest:"application/manifest+json"};
const policy="default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'self'";

export function createWorker(p1,{release,files}) {
    const sync=withPatientPortal(withAtomicSync(p1));
    const approved=new Map(Object.entries(files));
    return {
        async fetch(request,env,ctx){
            const path=new URL(request.url).pathname;
            const name=path==="/"?"index.html":path.slice(1);
            if(!approved.has(name)||!["GET","HEAD"].includes(request.method))return sync.fetch(request,env,ctx);
            const key="p2-static/"+release+"/"+name;
            const hash='"'+approved.get(name)+'"';
            const headers={
                "Content-Type":mime[name.split(".").at(-1)],"Cache-Control":"no-cache","ETag":hash,
                "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
                "Content-Security-Policy":name==="xlsx-worker.mjs"?
                    "default-src 'none'; worker-src 'self' blob:; script-src 'self' blob:":policy,
            };
            if(request.headers.get("if-none-match")===hash)return new Response(null,{status:304,headers});
            const object=await (request.method==="HEAD"?env.FILES.head(key):env.FILES.get(key));
            if(!object)return new Response("Arquivo indisponível.",{status:503,headers:{"Cache-Control":"no-store"}});
            headers["Content-Length"]=String(object.size);
            return new Response(request.method==="HEAD"?null:object.body,{headers});
        },
    };
}
