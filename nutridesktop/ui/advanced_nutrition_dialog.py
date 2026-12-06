from __future__ import annotations
import json
from PySide6.QtWidgets import (QDialog,QVBoxLayout,QHBoxLayout,QLabel,QTableWidget,QHeaderView,
                               QInputDialog,QMessageBox,QFileDialog)
from .common import button,item,show_error
from nutridesktop.services.plans import display_nutrient
from nutridesktop.services.advanced_nutrition import analyze_plan, analyze_quality, UNITS, FAO_2013_OVER_3

class AdvancedNutritionDialog(QDialog):
    def __init__(self,plan_id,repo,parent=None):
        super().__init__(parent)
        self.plan_id,self.repo=plan_id,repo
        self.setWindowTitle('Análise nutricional avançada');self.resize(980,720)
        layout=QVBoxLayout(self)
        info=QLabel('Totais do plano; N/D ou parcial significa composição incompleta. Metas são definidas pelo profissional e não representam diagnóstico de deficiência.')
        info.setWordWrap(True);layout.addWidget(info)
        self.table=QTableWidget(0,6);self.table.setHorizontalHeaderLabels(['Nutriente','Unidade','Total','Meta','Adequação','Situação'])
        self.table.horizontalHeader().setSectionResizeMode(QHeaderView.Stretch);layout.addWidget(self.table)
        actions=QHBoxLayout();actions.addWidget(button('Configurar meta',self.edit_target,True));actions.addWidget(button('Qualidade proteica',self.quality));actions.addWidget(button('Revisar ajustes',self.adjustments));actions.addWidget(button('Fechar',self.accept));layout.addLayout(actions)
        self.refresh()
    def refresh(self):
        self.data=analyze_plan(self.plan_id,self.repo)
        self.names=list(self.data['nutrients'])
        targets={t['nutrient']:t for t in self.data['targets']}
        self.table.setRowCount(len(self.names))
        for row,n in enumerate(self.names):
            target=targets.get(n)
            values=(n.replace('_',' ').title(),UNITS.get(n,'mg'),display_nutrient(self.data['nutrients'][n],2),
                    target['target'] if target else '—',f"{target['pct']:.1f}%" if target and target['pct'] is not None else '—',
                    target['status'] if target else 'Sem meta')
            for col,value in enumerate(values):self.table.setItem(row,col,item(value))
    def edit_target(self):
        row=self.table.currentRow()
        if row<0:return
        n=self.names[row];unit=UNITS.get(n,'mg')
        value,ok=QInputDialog.getDouble(self,'Meta profissional',f'Meta de {n} ({unit})',0,0,1000000,3)
        if not ok:return
        minimum,ok=QInputDialog.getDouble(self,'Limite inferior',f'Mínimo ({unit})',0,0,value,3)
        if not ok:return
        maximum,ok=QInputDialog.getDouble(self,'Limite superior',f'Máximo ({unit})',value,value,1000000,3)
        if not ok:return
        self.repo.set_target(self.plan_id,n,value,unit,minimum,maximum);self.refresh()
    def adjustments(self):
        QMessageBox.information(self,'Revisão de ajustes','\n'.join(self.data['guidance']) or 'Nenhum desvio identificado nas metas configuradas.')
    def quality(self):
        if QMessageBox.question(self,'Referência FAO 2013','Usar padrão de aminoácidos para maiores de 3 anos, adolescentes e adultos? Não use esta referência para menores de 3 anos.')!=QMessageBox.Yes:return
        kwargs={}
        if QMessageBox.question(self,'Digestibilidade','Você possui coeficientes medidos para a mistura alimentar avaliada? Sem eles, somente o escore de aminoácidos é calculável.')==QMessageBox.Yes:
            path,_=QFileDialog.getOpenFileName(self,'Coeficientes documentados (JSON)','','JSON (*.json)')
            if not path:return
            try:
                with open(path,encoding='utf-8') as f:payload=json.load(f)
                if not str(payload.get('source','')).strip():raise ValueError('Informe a fonte científica dos coeficientes.')
                kwargs={'faecal_digestibility':payload.get('faecal_digestibility'),'ileal_digestibility':payload.get('ileal_digestibility')}
                if QMessageBox.question(self,'Confirmar fonte',f"Fonte: {payload['source']}\nConfirme que os dados medidos correspondem à mistura deste plano.")!=QMessageBox.Yes:return
            except Exception as exc:show_error(self,'Qualidade proteica',exc);return
        quality=analyze_quality(self.data['nutrients'],pattern=FAO_2013_OVER_3,**kwargs)
        lines=[f"{name.upper()}: {quality[name]:.1f}%" if quality[name] is not None else f"{name.upper()}: N/D" for name in ('aas','diaas','pdcaas')]
        lines.append('Aminoácido/grupo limitante: '+str(quality['limiting'] or 'N/D'))
        lines.append('AAS/DIAAS: FAO 2013, >3 anos. PDCAAS: padrão convencional FAO 1991, com digestibilidade fecal. Não substitui avaliação clínica.')
        QMessageBox.information(self,'Qualidade proteica','\n'.join(lines))
