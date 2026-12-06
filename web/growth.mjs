const thresholds={
    waz:[[-3,"Muito baixo peso para idade"],[-2,"Baixo peso para idade"],[2,"Peso adequado para idade"],[Infinity,"Peso elevado para idade"]],
    haz:[[-3,"Muito baixa estatura para idade"],[-2,"Baixa estatura para idade"],[Infinity,"Estatura adequada para idade"]],
    bmiz:[[-3,"Magreza acentuada"],[-2,"Magreza"],[1,"Eutrofia"],[2,"Sobrepeso"],[3,"Obesidade"],[Infinity,"Obesidade grave"]],
};
export const growthLabels={waz:"Peso por idade",haz:"Estatura por idade",bmiz:"IMC por idade",wfhz:"Peso por estatura"};
const decoded=new WeakMap();
function parameters(series,day) {
    const match=series.find(([start,end])=>day>=start && day<=end);
    if(!match)return null;
    let data=decoded.get(match);
    if(!data){
        data=new DataView(Uint8Array.from(atob(match[2]),char=>char.charCodeAt(0)).buffer);
        decoded.set(match,data);
    }
    const offset=(day-match[0])*24;
    const values=[0,8,16].map(delta=>data.getFloat64(offset+delta,true));
    return values.every(Number.isFinite)?values:null;
}

// Polynomial approximation of the standard normal cumulative distribution.
function percentile(z) {
    const x=Math.abs(z),t=1/(1+.2316419*x);
    const tail=Math.exp(-.5*x*x)/Math.sqrt(2*Math.PI)*t*
        (.319381530+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
    return 100*(z<0?tail:1-tail);
}

export function growthAssessment(reference,sex,birth,data,peso,altura_cm,measurementPosition=null) {
    const idade_dias=(Date.parse(data+"T00:00:00Z")-Date.parse(birth+"T00:00:00Z"))/86400000;
    if (!reference[sex]||!Number.isInteger(idade_dias)||idade_dias<0||idade_dias>6949) {
        throw Error("Confira o nascimento, o sexo e a idade na data da medida. A referência atende até 19 anos.");
    }
    if(!(peso>=1&&peso<=300&&altura_cm>=30&&altura_cm<=230))throw Error("Confira o peso e a estatura.");
    if (![null,"standing","recumbent"].includes(measurementPosition))throw Error("Posição inválida.");
    if(idade_dias<=730&&measurementPosition==="standing")altura_cm+=.7;
    if(idade_dias>730&&measurementPosition==="recumbent")altura_cm-=.7;
    const imc=peso/(altura_cm/100)**2, result={};
    for(const [key,value] of Object.entries({waz:peso,haz:altura_cm,bmiz:imc})){
        if(key==="waz"&&idade_dias>Math.floor(10*365.25))continue;
        const lms=parameters(reference[sex][key],idade_dias);
        if(!lms){
            if(key==="waz")continue;
            throw Error("A referência do desktop não cobre essa idade em dias.");
        }
        const [l,m,s]=lms, z=l===0?(value/m-1)/s:((value/m)**l-1)/(l*s);
        const bands=key==="bmiz"&&idade_dias<=Math.floor(5*365.25)?[[-3,"Magreza acentuada"],[-2,"Magreza"],[1,"Eutrofia"],[2,"Risco de sobrepeso"],[3,"Sobrepeso"],[Infinity,"Obesidade"]]:thresholds[key];
        const classification=bands.find(([upper])=>upper<=-2?z<upper:z<=upper)[1];
        result[key]={z,percentile:percentile(z),classification};
    }
    return {values:{data,idade_dias,peso,altura_cm,imc,waz:result.waz?.z??null,haz:result.haz.z,
        bmiz:result.bmiz.z,wfhz:null,source:"WHO 2006/2007"},result};
}
