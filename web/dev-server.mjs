// Local same-origin server for the browser and the selected sync environment.
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {Readable} from "node:stream";
import {pathToFileURL} from "node:url";
import {staticFiles} from "./static-files.mjs";

const contentTypes={
    html:"text/html; charset=utf-8",css:"text/css; charset=utf-8",mjs:"application/javascript; charset=utf-8",
    js:"application/javascript; charset=utf-8",json:"application/json; charset=utf-8",
    png:"image/png",webmanifest:"application/manifest+json",
};
const headers={
    "X-Content-Type-Options":"nosniff", "Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'self'",
};
function send(response,status,content) {
    response.writeHead(status,{...headers,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});
    response.end(JSON.stringify(content));
}

export function createWebServer(upstream) {
    const target=upstream ? new URL(upstream) : null;
    if (target && (!(target.protocol==="https:" || (target.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(target.hostname))) ||
        target.username || target.password || target.pathname!=="/" || target.search || target.hash)) {
        throw new Error("Informe a origem HTTPS do servidor de sincronização ou um endereço local.");
    }
    return createServer(async (request,response)=>{
        try {
            const url=new URL(request.url,"http://127.0.0.1");
            if (url.pathname.startsWith("/api/v1/sync/")||url.pathname.startsWith("/api/v1/portal/")) {
                if (!target) return send(response,503,{error:"sync_upstream_required"});
                const apiPath=/^\/api\/v1\/sync\/(?:account\/(?:challenge|register|login|logout)|session|pull|push(?:-atomic)?|files\/[a-f0-9]{64})$/;
                const portalPath=/^\/api\/v1\/portal\/(?:patient\/(?:plan|entry|entries)|clinic\/[a-f0-9]{32}\/(?:grant|plan|entries|revoke|photo))$/;
                if (!apiPath.test(url.pathname)&&!portalPath.test(url.pathname)) return send(response,404,{error:"not_found"});
                if (!["GET","POST","PUT"].includes(request.method)) return send(response,405,{error:"method"});
                const endpoint=new URL(url.pathname+url.search,target);
                const forwarded={
                    "user-agent":"NutriDesk/6.5.6",
                    ...(request.headers.authorization&&{authorization:request.headers.authorization}),
                    ...(request.headers["content-type"]&&{"content-type":request.headers["content-type"]}),
                };
                const outbound=await fetch(endpoint,{
                    method:request.method,headers:forwarded,redirect:"error",signal:AbortSignal.timeout(20000),
                    ...(request.method==="GET"?{}:{body:Readable.toWeb(request),duplex:"half"}),
                });
                response.writeHead(outbound.status,{...headers,
                    "Content-Type":outbound.headers.get("content-type")||"application/octet-stream","Cache-Control":"no-store"});
                if (outbound.body) Readable.fromWeb(outbound.body).on("error",()=>response.destroy()).pipe(response);
                else response.end();
                return;
            }
            if (!["GET","HEAD"].includes(request.method)) return send(response,405,{error:"method"});
            const name=url.pathname==="/"?"index.html":url.pathname.slice(1);
            if (!staticFiles.includes(name)) return send(response,404,{error:"not_found"});
            const asset=await readFile(new URL("./dist/"+name,import.meta.url));
            const security=name==="xlsx-worker.mjs"?{...headers,
                "Content-Security-Policy":"default-src 'none'; worker-src 'self' blob:; script-src 'self' blob:"}:headers;
            response.writeHead(200,{...security,"Content-Type":contentTypes[name.split(".").at(-1)],"Cache-Control":"no-cache"});
            response.end(request.method==="HEAD"?undefined:asset);
        } catch {
            if (!response.headersSent) send(response,502,{error:"upstream_unavailable"});
            else response.destroy();
        }
    });
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
    const port=Number(process.env.NUTRIDESK_WEB_PORT||4173);
    createWebServer(process.env.NUTRIDESK_SYNC_UPSTREAM).listen(port,"127.0.0.1",()=>{
        console.log(`NutriDesk em http://127.0.0.1:${port}/`);
    });
}
