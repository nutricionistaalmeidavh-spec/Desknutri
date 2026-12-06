"""UI-10: controls remain native Qt widgets, with explicit themed subcontrols."""
import re
from pathlib import Path
from PySide6.QtWidgets import QApplication, QComboBox, QDateEdit, QSpinBox, QCheckBox
from nutridesktop.ui_kit.theme import THEMES, build_stylesheet
from nutridesktop.ui.design_system import NutritionMetricCard, Card

def test_control_artwork_exists_for_each_theme():
    for theme in THEMES.values():
        css=build_stylesheet(theme)
        for selector in ("QComboBox::down-arrow","QDateEdit::down-arrow","QSpinBox::up-arrow","QCheckBox::indicator:checked","QRadioButton::indicator:checked","QScrollBar::handle:horizontal"):
            assert selector in css
        assets=re.findall(r'image: url\("([^"]+)"\)',css)
        assert len(assets)>=6
        assert all(Path(path).is_file() for path in assets)

def test_nutrition_metric_updates_without_changing_values():
    app=QApplication.instance() or QApplication([])
    card=NutritionMetricCard("Proteína","—","g","protein")
    card.set_value("82,5")
    assert card.value_label.text()=="82,5"
    assert card.property("nutrient")=="protein"
    assert "Proteína" in card.accessibleName()
    assert Card(level="hero").objectName()=="heroCard"
