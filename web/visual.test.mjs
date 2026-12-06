import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {statusTone, quickRange, NAV_ICONS} from "./visual.mjs";
import {staticFiles} from "./static-files.mjs";
const read=name=>readFileSync(new URL(name,import.meta.url),"utf8");
test("navigation icons and visual module are included in offline shell",()=>{
    assert.equal(Object.keys(NAV_ICONS).length,8);
    assert.ok(staticFiles.includes("visual.mjs"));
    assert.ok(read("sw.js").includes("./visual.mjs"));
});
test("agenda ranges include today and work across month boundaries",()=>{
    assert.deepEqual(quickRange(7,new Date(2026,11,29,12)),["2026-12-29","2027-01-04"]);
    assert.deepEqual(quickRange(1,new Date(2026,11,29,12)),["2026-12-29","2026-12-29"]);
});
test("badges preserve clinical status and neutral fallback",()=>{
    assert.equal(statusTone("Realizada"),"success");
    assert.equal(statusTone("Faltou"),"warning");
    assert.equal(statusTone("Cancelada"),"danger");
    assert.equal(statusTone("Remarcada"),"info");
    assert.equal(statusTone("outro"),"neutral");
});
test("rose semantic tokens match desktop foundation",()=>{
    const css=read("theme.css").split("\n")[0];
    for(const [name,value] of Object.entries({success:"#21663F",warning:"#855600",danger:"#A13547",info:"#3D5F98","text-muted":"#72646C"}))
        assert.ok(css.includes("--"+name+":"+value),name);
});
