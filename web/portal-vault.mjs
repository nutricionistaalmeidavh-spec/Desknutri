const enc=new TextEncoder(),dec=new TextDecoder();
const random=n=>crypto.getRandomValues(new Uint8Array(n));
async function key(password,salt){
 if(typeof password!=="string"||password.length<12||password.length>256)throw Error("Use uma senha local de 12 a 256 caracteres.");
 const material=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations:600000},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function createVault(password){
 const salt=random(16),secret=await key(password,salt);return {salt,secret};
}
export async function seal(vault,data){
 const iv=random(12),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode("nutridesk-patient-v1")},vault.secret,enc.encode(JSON.stringify(data)));
 return {version:1,salt:vault.salt,iv,cipher};
}
export async function openVault(password,box){
 if(box?.version!==1)throw Error("Cofre incompatível.");
 const secret=await key(password,box.salt);
 const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:box.iv,additionalData:enc.encode("nutridesk-patient-v1")},secret,box.cipher);
 return {vault:{salt:box.salt,secret},data:JSON.parse(dec.decode(plain))};
}
function db(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open("nutridesk-patient-private",1);
  request.onupgradeneeded=()=>request.result.createObjectStore("vault");
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
}
async function transaction(mode,action){
 const database=await db();
 try{return await new Promise((resolve,reject)=>{
  const tx=database.transaction("vault",mode),request=action(tx.objectStore("vault"));
  tx.oncomplete=()=>resolve(request.result);tx.onabort=tx.onerror=()=>reject(tx.error??Error("Armazenamento indisponível."));
 });}finally{database.close();}
}
export const readBox=()=>transaction("readonly",s=>s.get("current"));
export const writeBox=box=>transaction("readwrite",s=>s.put(box,"current"));
export const eraseBox=()=>transaction("readwrite",s=>s.delete("current"));
