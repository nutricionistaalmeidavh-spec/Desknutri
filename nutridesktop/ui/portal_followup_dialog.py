from PySide6.QtWidgets import QDialog,QVBoxLayout,QLabel,QTableWidget,QHeaderView
from .common import button,item
from nutridesktop.services.portal_cache import cached_followup

class PortalFollowupDialog(QDialog):
    def __init__(self,db,pid,parent=None):
        super().__init__(parent);self.setWindowTitle("Acompanhamento do portal");self.resize(950,650)
        root=QVBoxLayout(self)
        data=cached_followup(db,pid)
        note=QLabel("Registros autorrelatados; não são avaliações clínicas. Sincronize em Configurações → Sincronização para atualizar. Publicação, acesso e fotos são administrados pela web.")
        note.setWordWrap(True);root.addWidget(note)
        if not data:
            root.addWidget(QLabel("Nenhum diário sincronizado. O desktop continua independente do portal."))
        else:
            stamp=QLabel("Última cópia: "+data['refreshed_at']+(" • até 500 registros recentes" if data.get('truncated') else ""))
            stamp.setWordWrap(True);root.addWidget(stamp)
            table=QTableWidget(0,4);table.setHorizontalHeaderLabels(["Data","Tipo","Registro","Foto"]);table.horizontalHeader().setSectionResizeMode(QHeaderView.Stretch);table.setEditTriggers(QTableWidget.NoEditTriggers)
            rows=sorted(data.get('entries',[]),key=lambda e:e.get('day',''),reverse=True);table.setRowCount(len(rows))
            for i,e in enumerate(rows):
                kind=e.get('kind')
                if kind=='meal':desc=f"{e.get('meal','')}: {e.get('description','')}"+(f" — {e['quantity']} {e.get('unit','')}" if e.get('quantity') is not None else "")
                elif kind=='measurement':desc=" / ".join(f"{e[k]} {u}" for k,u in [('weight','kg'),('waist','cm')] if e.get(k) is not None)
                elif kind=='water':desc=f"{e.get('ml','')} mL"
                elif kind=='symptom':desc=f"{e.get('description','')} ({e.get('severity','')}/10)"
                else:desc=f"{e.get('coverage','')} — {e.get('difficulty','')}"
                for col,val in enumerate([e.get('day'),{'meal':'Refeição','measurement':'Medidas','water':'Água','symptom':'Sintoma','review':'Revisão'}.get(kind,kind),desc,"Disponível na web" if e.get('has_photo') else "—"]):table.setItem(i,col,item(val))
            root.addWidget(table)
        root.addWidget(button("Fechar",self.accept))
