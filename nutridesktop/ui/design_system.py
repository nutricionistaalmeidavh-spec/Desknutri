from __future__ import annotations
from PySide6.QtCore import Qt
from PySide6.QtGui import QColor
from PySide6.QtWidgets import QApplication,QButtonGroup,QCheckBox,QFrame,QVBoxLayout,QHBoxLayout,QLabel,QPushButton,QWidget,QGraphicsDropShadowEffect
from nutridesktop.ui_kit.theme import DEFAULT_THEME,THEMES,build_stylesheet,get_theme
from nutridesktop.ui_kit.icons import icon
from nutridesktop.ui_kit.motion import MotionPreference, environment_reduces_motion

COLORS={
    'brand':'#0F5B55','brand_hover':'#0B4E49','brand_soft':'#E7F3F0','ink':'#17211F','muted':'#697571',
    'line':'#DCE5E2','canvas':'#F6F9F8','surface':'#FFFFFF','warning':'#B7791F','danger':'#B5473C','info':'#2463B5'
}
# Compatibilidade: telas existentes continuam usando os objectNames originais,
# mas sua aparência agora vem dos tokens semânticos do UI Kit.
APP_STYLE=build_stylesheet(get_theme(DEFAULT_THEME))

class Card(QFrame):
    def __init__(self,parent=None,soft=False,*,level=None):
        super().__init__(parent)
        self.setObjectName({'hero':'heroCard','raised':'raisedCard'}.get(level,'softCard' if soft else 'card'))
        self.body=QVBoxLayout(self)
        self.body.setContentsMargins(18,16,18,16)
        self.body.setSpacing(9)
        if level in ('hero','raised'):
            shadow=QGraphicsDropShadowEffect(self)
            shadow.setBlurRadius(18 if level=='hero' else 12)
            shadow.setOffset(0,3)
            shadow.setColor(QColor(38,22,30,22))
            self.setGraphicsEffect(shadow)

class DomainIcon(QLabel):
    def __init__(self,name,size=22,parent=None):
        super().__init__(parent)
        self.glyph,self.glyph_size=name,size
        self.setObjectName('domainIcon')
        self.setFixedSize(size+18,size+18)
        self.setAlignment(Qt.AlignCenter)
        app=QApplication.instance()
        manager=app.property('theme_manager') if app else None
        self.refresh(getattr(manager,'key',None))
        if manager is not None:
            manager.theme_changed.connect(self.refresh)

    def refresh(self,key=None):
        size=self.glyph_size
        self.setPixmap(icon(self.glyph,get_theme(key).accent,size).pixmap(size,size))

def domain_icon(name,size=22,parent=None):
    return DomainIcon(name,size,parent)

def domain_heading(text, glyph):
    widget=QWidget()
    row=QHBoxLayout(widget)
    row.setContentsMargins(0,0,0,0)
    row.setSpacing(9)
    row.addWidget(domain_icon(glyph,18))
    title=section_title(text)
    title.setWordWrap(True)
    row.addWidget(title,1)
    return widget

class StatCard(Card):
    def __init__(self,label,value,detail='',parent=None,*,glyph=None,level=None):
        super().__init__(parent,level=level)
        a=QLabel(str(label));a.setObjectName('metricLabel');a.setWordWrap(True)
        if glyph:
            row=QHBoxLayout();row.addWidget(domain_icon(glyph,18));row.addWidget(a,1);self.body.addLayout(row)
        else:
            self.body.addWidget(a)
        v=QLabel(str(value));v.setObjectName('metricValue');v.setWordWrap(True);v.setAccessibleName(f'{label}: {value}');self.body.addWidget(v)
        if detail:
            d=QLabel(str(detail));d.setObjectName('muted');d.setWordWrap(True);self.body.addWidget(d)

class NutritionMetricCard(QFrame):
    """Measured intake, not an assessment of whether it is clinically adequate."""
    def __init__(self,label,value,unit,nutrient,parent=None):
        super().__init__(parent)
        self.setObjectName('nutritionMetric')
        self.setProperty('nutrient',nutrient)
        self._label,self._unit=label,unit
        lay=QVBoxLayout(self);lay.setContentsMargins(12,10,12,10);lay.setSpacing(3)
        title=QLabel(label);title.setObjectName('metricLabel');title.setWordWrap(True)
        lay.addWidget(title)
        row=QHBoxLayout()
        self.value_label=QLabel();self.value_label.setObjectName('nutritionValue')
        unit_label=QLabel(unit);unit_label.setObjectName('nutritionUnit')
        row.addWidget(self.value_label);row.addWidget(unit_label);row.addStretch()
        lay.addLayout(row)
        self.set_value(value)

    def set_value(self,value):
        self.value_label.setText(str(value))
        self.setAccessibleName(f'{self._label}: {value} {self._unit}')

class EmptyState(Card):
    """Estado vazio com mensagem contextual, sem recriar o widget."""
    def __init__(self,title,message='',parent=None):
        super().__init__(parent)
        self.title_label=QLabel(title)
        self.title_label.setAlignment(Qt.AlignCenter)
        self.title_label.setStyleSheet('font-size:16px;font-weight:700')
        self.body.addWidget(self.title_label)
        self.message_label=QLabel(message)
        self.message_label.setObjectName('muted')
        self.message_label.setWordWrap(True)
        self.message_label.setAlignment(Qt.AlignCenter)
        self.message_label.setVisible(bool(message))
        self.body.addWidget(self.message_label)

    def set_content(self,title,message=''):
        self.title_label.setText(title)
        self.message_label.setText(message)
        self.message_label.setVisible(bool(message))


class LoadingState(Card):
    def __init__(self,message='Carregando…',parent=None):
        super().__init__(parent,soft=True);m=QLabel(message);m.setObjectName('muted');m.setAlignment(Qt.AlignCenter);self.body.addWidget(m)

def section_title(text):
    q=QLabel(text);q.setObjectName('sectionTitle');return q


def muted(text):
    q=QLabel(text);q.setObjectName('muted');q.setWordWrap(True);return q


class ThemeSelector(Card):
    """Seletor de tema reutilizável, sem acoplar Configurações ao QSettings."""
    def __init__(self,current,on_change,parent=None):
        super().__init__(parent,soft=True);self.group=QButtonGroup(self);self.group.setExclusive(True)
        self.body.addWidget(section_title('Aparência'))
        self.body.addWidget(muted('O tema rosé é o padrão do NutriDesk. O tema escuro profissional continua disponível.'))
        for key,theme in THEMES.items():
            b=QPushButton(theme.label);b.setCheckable(True);b.setChecked(key==current);b.setProperty('primary',key==current)
            b.clicked.connect(lambda checked=False,k=key:on_change(k) if checked else None);self.group.addButton(b);self.body.addWidget(b)
        self.motion_preference=MotionPreference()
        self.reduce_motion=QCheckBox('Reduzir animações')
        self.reduce_motion.setChecked(self.motion_preference.reduced())
        self.reduce_motion.setEnabled(not environment_reduces_motion())
        self.reduce_motion.setToolTip('Desativa transições visuais sem alterar funcionalidades.')
        self.reduce_motion.toggled.connect(self.motion_preference.set_reduced)
        self.body.addWidget(self.reduce_motion)
