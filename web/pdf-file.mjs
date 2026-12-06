import {PDFDocument, StandardFonts, rgb} from "pdf-lib";

const accents={clean_clinical:0x145c57,minimal:0x303735,modern_teal:0x0f6f68,materno_infantil:0x8a5b79};
const ink=rgb(.15,.19,.18);
function color(hex) {return rgb((hex>>16)/255,((hex>>8)&255)/255,(hex&255)/255);}
function wrap(content,font,size,width) {
    const supported=new Set(font.getCharacterSet());
    const text=Array.from(content.normalize("NFC"),char=>
        supported.has(char.codePointAt(0))||char==="\n"?char:"?").join("");
    const lines=[];
    const fits=line=>font.widthOfTextAtSize(line,size)<=width;
    for(const row of text.split("\n")){
        let line="";
        for(const word of row.split(/\s+/)){
            const next=line?line+" "+word:word;
            if(fits(next)){line=next;continue;}
            if(line)lines.push(line);
            line="";
            for(const char of word){
                if(line && !fits(line+char)){lines.push(line);line="";}
                line+=char;
            }
        }
        lines.push(line);
    }
    return lines;
}

export async function makePDF(paper,title,day) {
    const document=await PDFDocument.create();
    document.setTitle(title);
    document.setCreationDate(new Date(day+"T00:00:00Z"));
    document.setModificationDate(new Date(day+"T00:00:00Z"));
    const regular=await document.embedFont(StandardFonts.Helvetica);
    const bold=await document.embedFont(StandardFonts.HelveticaBold);
    const accent=color(accents[paper.dataset.template]??accents.clean_clinical);
    const margin=42,width=511,lineHeight=14;
    let page,y;
    function addPage(){page=document.addPage([595,842]);y=800;}
    function space(height){if(y-height<margin)addPage();}
    function text(node,size,font,paint){
        for(const line of wrap(node.textContent,font,size,width)){
            space(size+4);
            if(line)page.drawText(line,{x:margin,y,size,font,color:paint});
            y-=size+4;
        }
        y-=6;
    }
    function grid(node){
        const rows=[...node.rows];
        const columns=Math.max(1,rows[0]?.cells.length??1);
        const columnWidth=width/columns;
        for (const row of rows) {
            const header=row.parentElement.tagName==="THEAD";
            const font=header?bold:regular;
            const cells=[...row.cells].map(cell=>wrap(cell.textContent,font,10,
                columnWidth*(cell.colSpan||1)-10));
            const height=Math.max(1,...cells.map(lines=>lines.length));
            if(height*lineHeight<700)space(height*lineHeight);
            for(let index=0;index<height;index++){
                space(lineHeight);
                cells.forEach((lines,col)=>{
                    if(lines[index])page.drawText(lines[index],{x:margin+5+col*columnWidth,y,size:10,font,color:header?accent:ink});
                });
                y-=lineHeight;
            }
            page.drawLine({start:{x:margin,y:y+3},end:{x:margin+width,y:y+3},thickness:.4,color:rgb(.78,.83,.82)});
            y-=5;
        }
    }
    addPage();
    for(const block of paper.children){
        const table=block.querySelector("table");
        if(table){grid(table);continue;}
        if(block.tagName==="H1"){text(block,20,bold,accent);continue;}
        if(block.tagName==="H2"){space(42);text(block,14,bold,accent);continue;}
        text(block,11,regular,ink);
    }
    return document.save();
}
