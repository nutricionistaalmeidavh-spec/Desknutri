import {readSheet} from "read-excel-file/browser";

self.addEventListener("message",async ({data:file})=>{
    try {
        const rows=await readSheet(file,1);
        self.postMessage({rows});
    } catch {
        self.postMessage({error:"Não foi possível ler a primeira aba do XLSX."});
    }
});
