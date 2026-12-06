"""WHO 2006/2007 growth adapter using packaged LMS reference data.

The runtime dependency `pygrowthstandards` embeds pre-processed WHO reference
records for 0-19 years. We call its functional z-score/percentile API rather
than maintaining approximate medians in application code.
"""
from __future__ import annotations
from dataclasses import dataclass
from inspect import signature
from math import erf,sqrt,isfinite

@dataclass
class GrowthResult:
    indicator:str; zscore:float|None; percentile:float|None; classification:str; source:str="WHO 2006/2007"

def _classify(ind,z,age_days=None):
    if z is None:return "Não calculado"
    if ind=="bmi":
        if z < -3:return "Magreza acentuada"
        if z < -2:return "Magreza"
        if z <= 1:return "Eutrofia"
        if age_days is not None and age_days <= int(5*365.25):
            if z <= 2:return "Risco de sobrepeso"
            if z <= 3:return "Sobrepeso"
            return "Obesidade"
        if z <= 2:return "Sobrepeso"
        if z <= 3:return "Obesidade"
        return "Obesidade grave"
    if ind=="stature":
        if z < -3:return "Muito baixa estatura para idade"
        if z < -2:return "Baixa estatura para idade"
        return "Estatura adequada para idade"
    if ind=="weight":
        if z < -3:return "Muito baixo peso para idade"
        if z < -2:return "Baixo peso para idade"
        if z <= 2:return "Peso adequado para idade"
        return "Peso elevado para idade"
    if ind=="weight_stature":
        if z < -3:return "Magreza acentuada"
        if z < -2:return "Magreza"
        if z <= 1:return "Eutrofia"
        if z <= 2:return "Risco de sobrepeso"
        if z <= 3:return "Sobrepeso"
        return "Obesidade"
    return "Sem classificação"

def _api():
    try:
        from pygrowthstandards import functional
        return functional
    except ImportError as exc:
        raise RuntimeError("Instale pygrowthstandards>=0.1.3 para cálculos WHO oficiais.") from exc

def _supports_weight_stature(api):
    """A 0.1.3 publicada não expõe ainda os eixos x da API de weight/stature.

    Só habilitamos esse indicador quando zscore e percentile aceitarem
    explicitamente `x_var_type` e `x_value`. Os demais indicadores WHO não são
    alterados nem aproximados quando a capacidade opcional não existe.
    """
    try:
        for fn in (api.zscore,api.percentile):
            params=signature(fn).parameters
            if "x_var_type" not in params or "x_value" not in params:return False
        return True
    except (TypeError,ValueError):
        return False

def assess(sex:str,age_days:int,weight_kg=None,height_cm=None, *, measurement_position=None):
    if sex not in {"M","F"}: raise ValueError("Sexo deve ser M ou F")
    if age_days<0 or age_days>int(19*365.25)+10: raise ValueError("WHO 2006/2007 suportado até 19 anos")
    if weight_kg is None and height_cm is None:raise ValueError("Informe peso ou estatura.")
    for label,value in (("Peso",weight_kg),("Estatura",height_cm)):
        if value is not None and (not isfinite(float(value)) or float(value)<=0):raise ValueError(f"{label} inválido.")
    weight_kg=float(weight_kg) if weight_kg is not None else None
    height_cm=float(height_cm) if height_cm is not None else None
    if measurement_position not in (None,'standing','recumbent'):raise ValueError("Posição de medição inválida.")
    # WHO LMS table uses recumbent length through day 730, standing height from day 731.
    if height_cm is not None:
        if age_days<=730 and measurement_position=='standing':height_cm+=0.7
        elif age_days>730 and measurement_position=='recumbent':height_cm-=0.7
        if height_cm<=0:raise ValueError("Estatura corrigida inválida.")
    api=_api(); out={}
    def calc(alias,value,indicator,**kwargs):
        if value is None:return None
        z=float(api.zscore(alias,float(value),sex,age_days=age_days,**kwargs))
        # Package percentile returns normal CDF in [0,1].
        p=float(api.percentile(alias,float(value),sex,age_days=age_days,**kwargs))*100
        if not isfinite(z) or not isfinite(p) or not 0<=p<=100:raise ValueError("Resultado WHO indisponível para esta medida.")
        return GrowthResult(indicator,z,p,_classify(indicator,z,age_days))
    if weight_kg is not None:
        try: out["weight_age"]=calc("weight",weight_kg,"weight") if age_days <= int(10*365.25) else None
        except (ValueError,KeyError): out["weight_age"]=None
    if height_cm is not None:
        out["height_age"]=calc("stature",height_cm,"stature")
    if weight_kg is not None and height_cm is not None:
        bmi=weight_kg/(height_cm/100)**2; out["bmi_age"]=calc("bmi",bmi,"bmi")
        if age_days <= int(5*365.25):
            if _supports_weight_stature(api):
                out["weight_height"]=calc("weight_stature",weight_kg,"weight_stature",x_var_type="stature",x_value=height_cm)
            else:
                out["weight_height"]=None
    return out
