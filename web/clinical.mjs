// Calculation rules mirror nutridesktop/clinical/formulas.py.
export const factors = {
    "Sedentário": 1.2, "Levemente ativo": 1.375, "Moderadamente ativo": 1.55,
    "Muito ativo": 1.725, "Extremamente ativo": 1.9,
};
export const formulas = ["Mifflin-St Jeor", "Harris-Benedict", "Katch-McArdle", "Cunningham"];
export const folds = ["triceps", "biceps", "subescapular", "suprailiaca", "abdominal", "coxa", "peitoral", "axilar", "panturrilha"];
const coefficients = {
    M: [[19,1.1620,.0630],[29,1.1631,.0632],[39,1.1422,.0544],[49,1.1620,.07],[999,1.1715,.0779]],
    F: [[19,1.1549,.0678],[29,1.1599,.0717],[39,1.1423,.0632],[49,1.1333,.0612],[999,1.1339,.0645]],
};
export function ageOn(birth, date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birth || "") || birth > date) return null;
    return +date.slice(0, 4) - +birth.slice(0, 4) - Number(date.slice(5) < birth.slice(5));
}
export function assessment(sex, birth, values) {
    const age = ageOn(birth, values.data);
    const { peso, altura_cm: height, bia_pg: impedance, formula_tmb: formula, atividade: activity } = values;
    if (age === null || age > 130 || !(peso > 0) || !(height > 0) || !(activity in factors) || !coefficients[sex]) {
        throw new Error("Informe nascimento, peso, altura e nível de atividade válidos.");
    }
    const male = sex === "M", imc = peso / (height / 100) ** 2;
    const results = {};
    const sum = keys => keys.every(k => values["dobra_" + k] != null) ?
        keys.reduce((v, k) => v + values["dobra_" + k], 0) : null;
    const siri = d => (4.95 / d - 4.50) * 100;
    const jp7 = sum(["peitoral","axilar","triceps","subescapular","abdominal","suprailiaca","coxa"]);
    if (jp7 !== null) results["Jackson & Pollock 7 dobras"] = siri(male ?
        1.112-.00043499*jp7+.00000055*jp7*jp7-.00028826*age :
        1.097-.00046971*jp7+.00000056*jp7*jp7-.00012828*age);
    const jp3 = sum(male ? ["peitoral","abdominal","coxa"] : ["triceps","suprailiaca","coxa"]);
    if (jp3 !== null) results["Jackson & Pollock 3 dobras"] = siri(male ?
        1.10938-.0008267*jp3+.0000016*jp3*jp3-.0002574*age :
        1.0994921-.0009929*jp3+.0000023*jp3*jp3-.0001392*age);
    const dw = sum(["biceps","triceps","subescapular","suprailiaca"]);
    if (dw > 0) {
        const [, c, m] = coefficients[sex].find(([limit]) => age <= limit);
        results["Durnin & Womersley"] = (4.57 / (c - m * Math.log10(dw)) - 4.142) * 100;
    }
    const petroski = sum(male ? ["subescapular","triceps","suprailiaca","panturrilha"] : ["axilar","suprailiaca","coxa","panturrilha"]);
    if (petroski !== null) results["Petroski 4 dobras (BR)"] = siri(male ?
        1.10726863-.00081201*petroski+.00000212*petroski*petroski-.00041761*age :
        1.03465850-.00063129*petroski*petroski-.000311*age-.00048890*peso+.00051345*height);
    const skin = Object.values(results);
    const deurenberg = 1.2 * imc + .23 * age - 10.8 * Number(male) - 5.4;
    results["Deurenberg (estimativa por IMC)"] = deurenberg;
    if (impedance != null) results["Bioimpedância (informado)"] = impedance;
    const fatPct = impedance ?? (skin.length ? skin.reduce((a, b) => a + b) / skin.length : deurenberg);
    if (!Number.isFinite(fatPct) || fatPct < 0 || fatPct > 100 ||
        (impedance == null && skin.some(value => !Number.isFinite(value) || value < 0 || value > 100))) {
        throw new Error("A estimativa de composição ficou fora da faixa de 0 a 100%. Revise as dobras ou informe a bioimpedância.");
    }
    const fat = peso * fatPct / 100, lean = peso - fat;
    const rates = {
        "Mifflin-St Jeor": 10*peso + 6.25*height - 5*age + (male ? 5 : -161),
        "Harris-Benedict": male ? 88.362+13.397*peso+4.799*height-5.677*age : 447.593+9.247*peso+3.098*height-4.330*age,
        "Katch-McArdle": 370 + 21.6*lean, Cunningham: 500 + 22*lean,
    };
    const tmb = rates[formula] ?? rates[formulas[0]], get = tmb * factors[activity];
    const vet = get * (1 + (values.ajuste_pct ?? 0) / 100), ptn = (values.ptn_gkg ?? 1.2) * peso;
    const lip = vet * ((values.lip_pct ?? 30) / 100) / 9;
    return {
        idade: age, imc, detalhes_pg: JSON.stringify(results), pg_final: fatPct,
        origem_pg: impedance != null ? "Bioimpedância" : skin.length ? `média de ${skin.length} método(s) com dobras` : "Deurenberg",
        massa_gorda: fat, massa_magra: lean, tmb, fator_atividade: factors[activity], get_total: get,
        vet, ptn_g: ptn, lip_g: lip, cho_g: (vet - ptn*4 - lip*9) / 4,
    };
}

export const nutrients = {kcal:"Energia (kcal)", proteina:"Proteína (g)", lipideos:"Lipídios (g)", carboidrato:"Carboidrato (g)",
    fibra:"Fibra (g)", calcio:"Cálcio (mg)", ferro:"Ferro (mg)", zinco:"Zinco (mg)", magnesio:"Magnésio (mg)",
    vitamina_c:"Vitamina C (mg)", sodio:"Sódio (mg)", potassio:"Potássio (mg)",
    fosforo:"Fosforo (mg)",
    cobre:"Cobre (mg)",
    tiamina:"Tiamina (mg)",
    riboflavina:"Riboflavina (mg)",
    piridoxina:"Piridoxina (mg)",
    niacina:"Niacina (mg)",
    vitamina_a_rae:"Vitamina a rae (µg)",
    vitamina_d:"Vitamina d (µg)",
    vitamina_e:"Vitamina e (mg)",
    vitamina_k:"Vitamina k (µg)",
    vitamina_b12:"Vitamina b12 (µg)",
    folato:"Folato (µg)",
    selenio:"Selenio (µg)",
    triptofano:"Triptofano (mg)",
    treonina:"Treonina (mg)",
    isoleucina:"Isoleucina (mg)",
    leucina:"Leucina (mg)",
    lisina:"Lisina (mg)",
    metionina:"Metionina (mg)",
    cistina:"Cistina (mg)",
    fenilalanina:"Fenilalanina (mg)",
    tirosina:"Tirosina (mg)",
    valina:"Valina (mg)",
    histidina:"Histidina (mg)",
    acido_linoleico:"Acido linoleico (g)",
    acido_alfa_linolenico:"Acido alfa linolenico (g)",
    epa:"Epa (g)",
    dha:"Dha (g)" };

// Unknown composition is not zero. Numeric zero remains a valid value.
const number=value=>typeof value==="number"&&Number.isFinite(value)&&value>=0?value:null;
export function planTotals(store,planId){
 const totals=Object.fromEntries(Object.keys(nutrients).map(k=>[k,0]));
 const read=id=>store.get(id)?.payload?.values;
 const ingredients=store.list("receita_ingredientes");
 for(const line of store.list("plano_itens").filter(row=>row.payload.refs.plano_id===planId)){
  const {refs,values}=line.payload;
  const recipe=refs.receita_id?read(refs.receita_id):null;
  const rows=refs.receita_id?ingredients.filter(row=>row.payload.refs.receita_id===refs.receita_id):[];
  const scaled=(food,k,qty)=>{const q=number(qty),n=number(food?.[k]);return q===0?0:q===null||n===null?null:n*q/100;};
  for(const k of Object.keys(nutrients)){
   let value=null;
   if(refs.alimento_id)value=scaled(read(refs.alimento_id),k,values.quantidade_g);
   else if(recipe&&rows.length&&number(recipe.porcoes)>0){
    const q=number(values.quantidade_porcoes??1);
    const parts=rows.map(row=>scaled(read(row.payload.refs.alimento_id),k,row.payload.values.quantidade_g));
    if(q===0)value=0;else if(q!==null&&parts.every(v=>v!==null))value=parts.reduce((a,b)=>a+b,0)*q/recipe.porcoes;
   }
   totals[k]=totals[k]===null||value===null?null:totals[k]+value;
  }
 }
 return totals;
}
