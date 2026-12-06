"""Regressões dos refinamentos operacionais, sem dados clínicos reais."""
import pytest
from PySide6.QtCore import QDate
from PySide6.QtWidgets import QApplication, QCalendarWidget, QDateEdit, QLabel, QTableWidget, QTableWidgetItem
from nutridesktop.ui.refinement import UiRefinementMixin
from nutridesktop.ui.patient_dialog import PatientDialog
from nutridesktop.ui.refined_patient_dialog import ComparisonStatCard

@pytest.fixture(scope="module")
def app():
    return QApplication.instance() or QApplication([])

def test_agenda_quick_range_updates_both_dates_and_refreshes_once(app):
    class Shell(UiRefinementMixin):
        def refresh_agenda(self):
            self.refreshes += 1
    shell = Shell()
    shell.ag_calendar = QCalendarWidget()
    shell.ag_start, shell.ag_end = QDateEdit(), QDateEdit()
    shell.refreshes = 0
    today = QDate.currentDate()
    shell._agenda_quick_range(7)
    assert shell.ag_start.date() == today
    assert shell.ag_end.date() == today.addDays(6)
    assert shell.ag_calendar.selectedDate() == today
    assert shell.refreshes == 1

def test_comparison_is_descriptive_not_a_clinical_judgement(app):
    card = ComparisonStatCard("Peso", 60, 62, "kg")
    delta = card.findChild(QLabel, "comparisonDelta")
    assert delta.text() == "↑ +2.0 kg"
    assert "Variação" in delta.accessibleName()
    assert "objetivo" in delta.toolTip()

def test_deselected_plan_does_not_keep_previous_nutrients_or_items(app):
    class Editor:
        selected_plan_id = PatientDialog.selected_plan_id
        refresh_plan_summary = PatientDialog.refresh_plan_summary
    editor = Editor()
    editor.plan_table = QTableWidget(1, 1)
    editor.plan_table.setItem(0, 0, QTableWidgetItem("13"))
    editor.plan_table.selectRow(0)
    assert editor.selected_plan_id() == 13
    editor.plan_table.clearSelection()
    editor.plan_total_label = QLabel("1200 kcal")
    editor.plan_items = QTableWidget(1, 5)
    editor.refresh_plan_summary()
    assert editor.selected_plan_id() is None
    assert editor.plan_items.rowCount() == 0
    assert "Selecione" in editor.plan_total_label.text()
