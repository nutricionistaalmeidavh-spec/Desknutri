"""Preferência local de acessibilidade, sem tocar SQLite ou dados clínicos."""
import os
from PySide6.QtCore import QSettings

MOTION_KEY = "ui/reduce_motion"
PAGE_TRANSITION_MS = 160
MENU_TRANSITION_MS = 200
HOVER_MS = 100
CARD_TRANSITION_MS = 180

def environment_reduces_motion() -> bool:
    return os.environ.get("NUTRIDESK_REDUCE_MOTION", "").strip().casefold() in {"1", "true", "yes"}

class MotionPreference:
    def __init__(self, settings=None):
        self.settings = settings if settings is not None else QSettings("NutriDesk", "NutriDesk")

    def reduced(self) -> bool:
        return environment_reduces_motion() or self.settings.value(MOTION_KEY, False, type=bool)

    def set_reduced(self, value: bool):
        self.settings.setValue(MOTION_KEY, bool(value))
        self.settings.sync()
