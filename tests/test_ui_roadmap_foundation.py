"""Regressões da fundação visual — sem abrir ou alterar prontuários."""
import pytest
from PySide6.QtCore import QSettings
from PySide6.QtWidgets import QApplication, QPushButton
from nutridesktop.ui_kit.icons import icon, NAV_ICONS
from nutridesktop.ui_kit.motion import MotionPreference
from nutridesktop.ui_kit.theme import THEMES, DEFAULT_THEME
from nutridesktop.ui_kit.contrast import contrast_ratio
from nutridesktop.ui.view_models import NAV_GROUPS

@pytest.fixture(scope="module")
def app():
    return QApplication.instance() or QApplication([])

def test_semantic_badges_are_readable():
    for theme in THEMES.values():
        for tone in ("success", "warning", "danger", "info"):
            assert contrast_ratio(getattr(theme, tone), getattr(theme, tone + "_soft")) >= 4.5, (theme.key, tone)
    theme = THEMES[DEFAULT_THEME]
    assert contrast_ratio(theme.accent, theme.accent_contrast) >= 4.5

def test_navigation_icons_are_bundled_and_renderable(app):
    for names in NAV_GROUPS.values():
        for name in names:
            assert name in NAV_ICONS
            assert not icon(NAV_ICONS[name], "#A84770").isNull()
    assert icon("nonexistent", "#A84770").isNull()

def test_motion_preference_persists_and_env_overrides(tmp_path, monkeypatch):
    settings = QSettings(str(tmp_path / "ui.ini"), QSettings.IniFormat)
    monkeypatch.delenv("NUTRIDESK_REDUCE_MOTION", raising=False)
    pref = MotionPreference(settings)
    assert not pref.reduced()
    pref.set_reduced(True)
    assert MotionPreference(settings).reduced()
    pref.set_reduced(False)
    assert not pref.reduced()
    monkeypatch.setenv("NUTRIDESK_REDUCE_MOTION", "TRUE")
    assert pref.reduced()

def test_sidebar_toggle_preserves_navigation_and_accessible_names(app):
    from PySide6.QtWidgets import QLabel, QFrame, QScrollArea, QWidget
    from nutridesktop.ui.refinement import UiRefinementMixin

    class Shell(UiRefinementMixin, QWidget):
        pass

    shell = Shell()
    shell.sidebar_collapsed = False
    shell.sidebar_brand = QLabel("NutriDesk", shell)
    shell.sidebar_profile = QFrame(shell)
    shell.sidebar_scroll = QScrollArea(shell)
    shell.sidebar_toggle = QPushButton(shell)
    shell.sidebar_new_consultation = QPushButton("Nova consulta", shell)
    shell.sidebar_new_consultation.setAccessibleName("Nova consulta")
    shell.nav_sections = {"TRABALHO": QLabel("TRABALHO", shell)}
    shell.nav = {"Pacientes": QPushButton("Pacientes", shell)}
    shell.nav["Pacientes"].setAccessibleName("Pacientes")
    shell.toggle_sidebar()
    assert shell.sidebar_scroll.width() == 82
    assert shell.nav["Pacientes"].text() == ""
    assert shell.nav["Pacientes"].accessibleName() == "Pacientes"
    assert not shell.nav["Pacientes"].icon().isNull()
    assert shell.sidebar_toggle.accessibleName() == "Expandir menu"
    shell.toggle_sidebar()
    assert shell.sidebar_scroll.width() == 218
    assert shell.nav["Pacientes"].text() == "Pacientes"
    assert shell.sidebar_toggle.accessibleName() == "Recolher menu"
    shell.close()
