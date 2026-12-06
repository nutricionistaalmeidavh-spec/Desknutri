"""Local UI artwork and subcontrol stylesheet; no downloads or Qt widget replacement."""
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

# Original geometric glyphs, generated locally in the process-private temp directory.
@lru_cache(maxsize=1)
def _directory():
    return TemporaryDirectory(prefix="nutridesk-ui-")

@lru_cache(maxsize=64)
def _asset(shape, color):
    directory=Path(_directory().name)
    safe=color.lstrip("#")
    path=directory/f"{shape}-{safe}.svg"
    shapes={
        "down": '<path d="m6 9 6 6 6-6"/>',
        "up": '<path d="m6 15 6-6 6 6"/>',
        "left": '<path d="m15 6-6 6 6 6"/>',
        "right": '<path d="m9 6 6 6-6 6"/>',
        "check": '<path d="m5 12 4 4L19 6"/>',
        "mixed": '<path d="M5 12h14"/>',
        "calendar": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
    }
    path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="{color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">{shapes[shape]}</svg>',encoding="utf-8")
    return path.as_posix()

def control_stylesheet(t):
    down=_asset("down",t.text_secondary)
    up=_asset("up",t.text_secondary)
    calendar=_asset("calendar",t.text_secondary)
    check=_asset("check",t.accent_contrast)
    mixed=_asset("mixed",t.accent_contrast)
    left=_asset("left",t.text_secondary)
    right=_asset("right",t.text_secondary)
    return f"""
QComboBox, QDateEdit, QDateTimeEdit, QTimeEdit, QSpinBox, QDoubleSpinBox {{ padding-right: 32px; min-height: 20px; }}
QDateTimeEdit, QTimeEdit {{ background: {t.surface}; border: 1px solid {t.border}; border-radius: {t.radius_sm}px; padding: 8px 32px 8px 10px; }}
QComboBox:hover, QDateEdit:hover, QSpinBox:hover, QDoubleSpinBox:hover {{ border-color: {t.border_strong}; }}
QComboBox:focus, QAbstractSpinBox:focus {{ border-color: {t.accent}; }}
QComboBox:disabled, QAbstractSpinBox:disabled, QLineEdit:disabled {{ color: {t.text_muted}; background: {t.surface_alt}; }}
QComboBox::drop-down, QDateEdit::drop-down, QDateTimeEdit::drop-down {{ subcontrol-origin: padding; subcontrol-position: top right; width: 30px; border: none; border-top-right-radius: 8px; border-bottom-right-radius: 8px; background: transparent; }}
QComboBox::drop-down:hover, QDateEdit::drop-down:hover {{ background: {t.hover}; }}
QComboBox::down-arrow {{ image: url("{down}"); width: 17px; height: 17px; }}
QDateEdit::down-arrow, QDateTimeEdit::down-arrow {{ image: url("{calendar}"); width: 18px; height: 18px; }}
QComboBox QLineEdit {{ border: 0; padding: 0; background: transparent; }}
QComboBox QAbstractItemView {{ background: {t.surface_elevated}; color: {t.text}; border: 1px solid {t.border_strong}; border-radius: 8px; padding: 4px; outline: 0; selection-background-color: {t.active}; selection-color: {t.active_text}; }}
QComboBox QAbstractItemView::item {{ min-height: 28px; padding: 5px 9px; border-radius: 5px; }}
QComboBox QAbstractItemView::item:hover {{ background: {t.hover}; color: {t.text}; }}
QComboBox QAbstractItemView::item:selected {{ background: {t.active}; color: {t.active_text}; }}
QAbstractSpinBox::up-button, QAbstractSpinBox::down-button {{ subcontrol-origin: padding; width: 26px; border: none; background: transparent; }}
QAbstractSpinBox::up-button {{ subcontrol-position: top right; border-top-right-radius: 8px; }}
QAbstractSpinBox::down-button {{ subcontrol-position: bottom right; border-bottom-right-radius: 8px; }}
QAbstractSpinBox::up-button:hover, QAbstractSpinBox::down-button:hover {{ background: {t.hover}; }}
QAbstractSpinBox::up-arrow, QSpinBox::up-arrow {{ image: url("{up}"); width: 14px; height: 14px; }}
QAbstractSpinBox::down-arrow, QSpinBox::down-arrow {{ image: url("{down}"); width: 14px; height: 14px; }}
QAbstractSpinBox::up-arrow:off, QAbstractSpinBox::down-arrow:off {{ image: none; }}
QCheckBox, QRadioButton {{ spacing: 8px; }}
QCheckBox::indicator, QRadioButton::indicator {{ width: 17px; height: 17px; background: {t.surface}; border: 1px solid {t.border_strong}; }}
QCheckBox::indicator {{ border-radius: 5px; }}
QRadioButton::indicator {{ border-radius: 9px; }}
QCheckBox::indicator:hover, QRadioButton::indicator:hover {{ border-color: {t.accent}; }}
QCheckBox::indicator:checked {{ background: {t.accent}; border-color: {t.accent}; image: url("{check}"); }}
QCheckBox::indicator:indeterminate {{ background: {t.accent}; border-color: {t.accent}; image: url("{mixed}"); }}
QRadioButton::indicator:checked {{ background: {t.accent}; border: 4px solid {t.surface}; outline: 1px solid {t.accent}; }}
QCheckBox::indicator:disabled, QRadioButton::indicator:disabled {{ background: {t.surface_alt}; border-color: {t.border}; }}
QMenu {{ background: {t.surface_elevated}; color: {t.text}; border: 1px solid {t.border_strong}; padding: 5px; border-radius: 8px; }}
QMenu::item {{ padding: 7px 22px 7px 10px; border-radius: 5px; }}
QMenu::item:selected {{ background: {t.active}; color: {t.active_text}; }}
QMenu::item:disabled {{ color: {t.text_muted}; }}
QMenu::separator {{ height: 1px; background: {t.border}; margin: 4px; }}
QCalendarWidget QToolButton#qt_calendar_prevmonth {{ qproperty-icon: url("{left}"); }}
QCalendarWidget QToolButton#qt_calendar_nextmonth {{ qproperty-icon: url("{right}"); }}
QCalendarWidget QToolButton::menu-indicator {{ image: url("{down}"); width: 12px; height: 12px; }}
QScrollBar:horizontal {{ height: 10px; background: transparent; margin: 2px; }}
QScrollBar::handle:horizontal {{ min-width: 24px; background: {t.border_strong}; border-radius: 5px; }}
QScrollBar::add-line:horizontal, QScrollBar::sub-line:horizontal {{ width: 0; }}
QScrollBar::add-page, QScrollBar::sub-page {{ background: transparent; }}
QDialogButtonBox QPushButton, QMessageBox QPushButton {{ background: {t.surface}; border: 1px solid {t.border_strong}; min-width: 70px; }}
QDialogButtonBox QPushButton:default, QMessageBox QPushButton:default {{ background: {t.accent}; color: {t.accent_contrast}; border-color: {t.accent}; }}
"""
