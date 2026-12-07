"""Refinamento visual das fases 4–6.

A estratégia é de composição: este mixin sobrescreve somente shell e telas
selecionadas, preservando todos os handlers, repositories e serviços da janela
canônica existente.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta

from PySide6.QtCore import Qt, QDate, QLocale, QTimer, QSize, QSignalBlocker
from PySide6.QtGui import QKeySequence, QShortcut
from PySide6.QtWidgets import (
    QAbstractItemView,
    QCalendarWidget,
    QSizePolicy,
    QCheckBox,
    QComboBox,
    QDateEdit,
    QFrame,
    QGridLayout,
    QHeaderView,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QProgressBar,
    QMessageBox,
    QScrollArea,
    QStackedWidget,
    QTableWidget,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

from .common import button, item
from .design_system import Card, EmptyState, StatCard, muted, section_title, domain_heading, domain_icon
from .view_models import NAV_GROUPS, age_label
from nutridesktop.services.pending_actions import collect_pending_actions
from nutridesktop.services.plans import recipe_nutrient_details, display_nutrient
from nutridesktop.ui_kit.components import (
    FormGrid,
    FormSection,
    StatusBadge,
    TableToolbar,
    status_tone,
)
from nutridesktop.version import APP_VERSION
from nutridesktop.ui_kit.icons import icon, NAV_ICONS
from nutridesktop.ui_kit.theme import get_theme


class UiRefinementMixin:
    """Shell e telas refinadas sem alterar contratos funcionais."""

    PAGE_ALIASES = {
        "dashboard": "Dashboard",
        "início": "Dashboard",
        "inicio": "Dashboard",
        "paciente": "Pacientes",
        "pacientes": "Pacientes",
        "agenda": "Agenda",
        "biblioteca": "Biblioteca",
        "alimentos": "Alimentos",
        "receitas": "Receitas",
        "templates": "Templates",
        "protocolos": "Protocolos",
        "crescimento": "Crescimento WHO",
        "who": "Crescimento WHO",
        "materno": "Materno-infantil",
        "configurações": "Configurações",
        "configuracoes": "Configurações",
        "backup": "Configurações",
        "atualizações": "Atualizações",
        "atualizacoes": "Atualizações",
        "exportações": "Exportações",
        "exportacoes": "Exportações",
        "suporte": "Suporte",
    }

    # ------------------------------------------------------------------ shell
    def _build(self):
        root = QWidget()
        root.setObjectName("appRoot")
        self.setCentralWidget(root)
        outer = QHBoxLayout(root)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.setSpacing(0)

        side = QWidget()
        side.setObjectName("sidebar")
        sv = QVBoxLayout(side)
        sv.setContentsMargins(13, 16, 13, 12)
        sv.setSpacing(3)

        brand = QLabel("NutriDesk")
        brand.setObjectName("brand")
        self.sidebar_brand = brand
        sv.addWidget(brand)
        self.sidebar_new_consultation = button("Nova consulta", self.new_consultation, variant="primary")
        self.sidebar_new_consultation.setAccessibleName("Nova consulta")
        self.sidebar_new_consultation.setToolTip("Nova consulta • Ctrl+N")
        sv.addWidget(self.sidebar_new_consultation)
        self.nav = {}
        self.nav_sections = {}
        for section, names in NAV_GROUPS.items():
            label = QLabel(section)
            label.setObjectName("navSection")
            sv.addWidget(label)
            self.nav_sections[section] = label
            for name in names:
                nav_button = button(
                    name,
                    lambda checked=False, page=name: self.show_page(page),
                    variant="ghost",
                )
                nav_button.setAccessibleName(name)
                nav_button.setToolTip("Pacientes • Ctrl+P" if name == "Pacientes" else name)
                sv.addWidget(nav_button)
                self.nav[name] = nav_button

        sv.addStretch()
        profile = QFrame()
        profile.setObjectName("sidebarProfile")
        profile_layout = QHBoxLayout(profile)
        profile_layout.setContentsMargins(0, 10, 0, 0)
        profile_layout.setSpacing(4)
        profile_layout.addStretch()
        version = QLabel(f"v{APP_VERSION}")
        version.setObjectName("muted")
        profile_layout.addWidget(version)
        self.sidebar_profile = profile
        sv.addWidget(profile)
        sidebar_scroll = QScrollArea()
        sidebar_scroll.setObjectName("sidebarScroll")
        sidebar_scroll.setWidgetResizable(True)
        sidebar_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        self.sidebar_scroll = sidebar_scroll
        self.sidebar_collapsed = False
        sidebar_scroll.setFixedWidth(218)
        sidebar_scroll.setWidget(side)
        outer.addWidget(sidebar_scroll)

        main = QWidget()
        main_layout = QVBoxLayout(main)
        main_layout.setContentsMargins(0, 0, 0, 0)
        main_layout.setSpacing(0)

        topbar = QFrame()
        topbar.setObjectName("topbar")
        topbar_layout = QHBoxLayout(topbar)
        topbar_layout.setContentsMargins(22, 9, 22, 9)
        topbar_layout.setSpacing(10)
        self.sidebar_toggle = button("", self.toggle_sidebar, variant="ghost", compact=True)
        self.sidebar_toggle.setFixedSize(36, 36)
        topbar_layout.addWidget(self.sidebar_toggle)
        self.topbar_context = QLabel("NutriDesk  /  Dashboard")
        self.topbar_context.setObjectName("topbarContext")
        topbar_layout.addWidget(self.topbar_context)
        topbar_layout.addStretch()
        self.topbar_result = QLabel("")
        self.topbar_result.setObjectName("topbarResult")
        self.topbar_result.setVisible(False)
        topbar_layout.addWidget(self.topbar_result)
        self.global_search = QLineEdit()
        self.global_search.setObjectName("globalSearch")
        self.global_search.setPlaceholderText("Buscar paciente ou tela…   Ctrl+K")
        self.global_search.setClearButtonEnabled(True)
        self.global_search.setMaximumWidth(420)
        self.global_search.returnPressed.connect(self.run_global_search)
        topbar_layout.addWidget(self.global_search, 1)
        main_layout.addWidget(topbar)

        self.stack = QStackedWidget()
        content_scroll = QScrollArea()
        content_scroll.setObjectName("mainContentScroll")
        content_scroll.setWidgetResizable(True)
        content_scroll.setWidget(self.stack)
        self.stack.currentChanged.connect(lambda _: content_scroll.verticalScrollBar().setValue(0))
        main_layout.addWidget(content_scroll, 1)
        outer.addWidget(main, 1)
        self._refresh_shell_icons()

    def _refresh_shell_icons(self):
        if not hasattr(self, "sidebar_toggle"):
            return
        manager = getattr(self, "theme_manager", None)
        theme = get_theme(manager.key if manager is not None else None)
        for name, nav_button in self.nav.items():
            color = theme.active_text if nav_button.property("active") else theme.text_secondary
            nav_button.setIcon(icon(NAV_ICONS.get(name, "circle-help"), color))
            nav_button.setIconSize(QSize(18, 18))
        self.sidebar_new_consultation.setIcon(icon("plus", theme.accent_contrast))
        self.sidebar_new_consultation.setIconSize(QSize(18, 18))
        label = "Expandir menu" if self.sidebar_collapsed else "Recolher menu"
        self.sidebar_toggle.setIcon(icon("panel-left-open" if self.sidebar_collapsed else "panel-left-close", theme.text_secondary))
        self.sidebar_toggle.setIconSize(QSize(20, 20))
        self.sidebar_toggle.setToolTip(label)
        self.sidebar_toggle.setAccessibleName(label)

    def _apply_theme(self, key):
        super()._apply_theme(key)
        self._refresh_shell_icons()

    def _mark_nav(self, name):
        super()._mark_nav(name)
        self._refresh_shell_icons()

    def toggle_sidebar(self):
        self.sidebar_collapsed = not self.sidebar_collapsed
        collapsed = self.sidebar_collapsed
        self.sidebar_brand.setVisible(not collapsed)
        self.sidebar_profile.setVisible(not collapsed)
        for section in self.nav_sections.values():
            section.setVisible(not collapsed)
        for name, nav_button in self.nav.items():
            nav_button.setText("" if collapsed else name)
            nav_button.setProperty("navCollapsed", collapsed)
            nav_button.style().unpolish(nav_button)
            nav_button.style().polish(nav_button)
        self.sidebar_new_consultation.setText("" if collapsed else "Nova consulta")
        self.sidebar_new_consultation.setProperty("navCollapsed", collapsed)
        self.sidebar_new_consultation.style().unpolish(self.sidebar_new_consultation)
        self.sidebar_new_consultation.style().polish(self.sidebar_new_consultation)
        self.sidebar_scroll.setFixedWidth(82 if collapsed else 218)
        self._refresh_shell_icons()

    def _shortcuts(self):
        self.shortcuts = []
        bindings = [
            ("Ctrl+N", self.new_consultation),
            ("Ctrl+P", lambda: self.show_page("Pacientes")),
            ("Ctrl+K", self.focus_global_search),
        ]
        for sequence, callback in bindings:
            shortcut = QShortcut(QKeySequence(sequence), self)
            shortcut.activated.connect(callback)
            self.shortcuts.append(shortcut)

    def focus_global_search(self):
        if hasattr(self, "global_search"):
            self.global_search.setFocus()
            self.global_search.selectAll()

    def run_global_search(self):
        query = self.global_search.text().strip() if hasattr(self, "global_search") else ""
        if not query:
            return
        normalized = query.casefold()
        direct = self.PAGE_ALIASES.get(normalized)
        if direct:
            self.show_page(direct)
            self._set_search_feedback(f"Abrindo {direct}")
            return

        patients = self.pr.list(query)
        if patients:
            self.show_page("Pacientes")
            if hasattr(self, "patient_search"):
                self.patient_search.setText(query)
                self.refresh_patients()
                if len(patients) == 1 and self.patient_table.rowCount():
                    self.patient_table.selectRow(0)
            self._set_search_feedback(f"{len(patients)} paciente(s)")
            return

        foods = self.fr.search(query, 20)
        if foods:
            self.show_page("Biblioteca")
            if hasattr(self, "food_search"):
                self.food_search.setText(query)
            self._set_search_feedback(f"{len(foods)} alimento(s)")
            return
        self._set_search_feedback("Nenhum resultado")

    def _set_search_feedback(self, text: str):
        if not hasattr(self, "topbar_result"):
            return
        self.topbar_result.setText(text)
        self.topbar_result.setVisible(True)
        QTimer.singleShot(2800, lambda: self.topbar_result.setVisible(False))

    def show_page(self, name):
        # Rebuild the read-only dashboard on entry so consultation and patient counts are current.
        if name == "Dashboard" and name in self.pages:
            old_page = self.pages[name]
            self.stack.removeWidget(old_page)
            del self.pages[name]
            old_page.deleteLater()
        result = super().show_page(name)
        if hasattr(self, "topbar_context"):
            self.topbar_context.setText(f"NutriDesk  /  {name}")
        if hasattr(self, "nav") and name in self.nav:
            self._mark_nav(name)
        return result

    def page(self, title, subtitle=""):
        w = QWidget()
        v = QVBoxLayout(w)
        v.setContentsMargins(24, 18, 24, 20)
        v.setSpacing(12)
        heading = QLabel(title)
        heading.setObjectName("pageTitle")
        v.addWidget(heading)
        if subtitle:
            sub = QLabel(subtitle)
            sub.setObjectName("pageSubtitle")
            sub.setWordWrap(True)
            v.addWidget(sub)
        return w, v

    # --------------------------------------------------------------- dashboard
    def dashboard(self):
        w, v = self.page(
            "Dashboard",
            "Agenda, pendências e retornos primeiro; indicadores gerenciais ficam em segundo plano.",
        )
        patient_rows = self.pr.list()
        today = date.today()
        today_s = today.isoformat()
        consults = self.ag.list(today_s, today_s)
        upcoming = self.ag.list(today_s, (today + timedelta(days=7)).isoformat())
        pending_actions = collect_pending_actions(self.pr.db, today)
        objectives = self.ag.objective_distribution()

        hero = Card(level="hero")
        quick = QHBoxLayout()
        quick.addWidget(domain_icon("apple", 36))
        intro = QVBoxLayout()
        eyebrow = QLabel("CONSULTÓRIO NUTRICIONAL")
        eyebrow.setObjectName("eyebrow")
        intro.addWidget(eyebrow)
        title = QLabel("Seu dia de atendimentos")
        title.setObjectName("heroTitle")
        intro.addWidget(title)
        intro.addWidget(muted(QLocale(QLocale.Portuguese, QLocale.Brazil).toString(QDate.currentDate(), "dddd, d MMMM yyyy")))
        quick.addLayout(intro, 1)
        quick.addWidget(button("Atualizar painel", lambda: self.show_page("Dashboard"), variant="ghost"))
        quick.addWidget(button("Nova consulta", self.new_consultation, variant="primary"))
        hero.body.addLayout(quick)
        v.addWidget(hero)
        stats = QGridLayout()
        stats.setHorizontalSpacing(10)
        stats.setVerticalSpacing(10)
        values = [
            ("Consultas de hoje", len(consults), "Agenda do dia"),
            ("Pacientes ativos", len(patient_rows), "Prontuários cadastrados"),
            ("Retornos próximos", len([a for a in upcoming if a["data"] > today_s]), "Próximos 7 dias"),
            ("Pendências", len(pending_actions), "Ações que pedem atenção"),
        ]
        for index, data in enumerate(values):
            glyph = ("calendar-days", "users", "chart-no-axes-combined", "clipboard-list")[index]
            stats.addWidget(StatCard(*data, glyph=glyph, level="raised" if index == 0 else None), 0, index)
        v.addLayout(stats)

        operational = QGridLayout()
        operational.setHorizontalSpacing(12)
        operational.setVerticalSpacing(12)
        operational.setColumnStretch(0, 2)
        operational.setColumnStretch(1, 1)

        agenda_card = Card(level="raised")
        agenda_head = QHBoxLayout()
        agenda_head.addWidget(domain_heading("Agenda de hoje", "calendar-days"))
        agenda_head.addStretch()
        agenda_head.addWidget(button("Ver agenda", lambda: self.show_page("Agenda"), variant="ghost", compact=True))
        agenda_card.body.addLayout(agenda_head)
        if consults:
            for appointment in consults[:7]:
                row = QWidget()
                layout = QHBoxLayout(row)
                layout.setContentsMargins(0, 3, 0, 3)
                time_label = QLabel(str(appointment["hora"]))
                time_label.setFixedWidth(64)
                time_label.setObjectName("appointmentTime")
                patient_label = QLabel(str(appointment["paciente_nome"]))
                patient_label.setWordWrap(True)
                layout.addWidget(time_label)
                layout.addWidget(patient_label, 1)
                layout.addWidget(StatusBadge(appointment["status"]))
                agenda_card.body.addWidget(row)
            if len(consults) > 7:
                agenda_card.body.addWidget(muted(f"+{len(consults) - 7} consultas hoje — veja a agenda completa."))
        else:
            agenda_card.body.addWidget(muted("Nenhuma consulta agendada para hoje."))
        operational.addWidget(agenda_card, 0, 0)

        pending_card = Card(soft=True)
        pending_card.body.addWidget(domain_heading("Pendências clínicas", "clipboard-list"))
        if pending_actions:
            for action in pending_actions[:4]:
                title = QLabel(f"{action['patient_name']} • {action['title']}")
                title.setWordWrap(True)
                pending_card.body.addWidget(title)
                if action.get("detail"):
                    detail = muted(action["detail"])
                    detail.setWordWrap(True)
                    pending_card.body.addWidget(detail)
            if len(pending_actions) > 4:
                pending_card.body.addWidget(muted(f"+{len(pending_actions) - 4} pendências"))
        else:
            pending_card.body.addWidget(muted("Nenhuma pendência clínica ou operacional identificada."))
        operational.addWidget(pending_card, 0, 1)

        recent_card = Card()
        recent_head = QHBoxLayout()
        recent_head.addWidget(domain_heading("Pacientes recentes", "users"))
        recent_head.addStretch()
        recent_head.addWidget(button("Ver pacientes", lambda: self.show_page("Pacientes"), variant="ghost", compact=True))
        recent_card.body.addLayout(recent_head)
        recent = patient_rows[:6]
        if recent:
            for patient in recent:
                patient_button = button(
                    f"{patient['nome']}   •   {age_label(patient['data_nascimento'])}",
                    lambda checked=False, pid=patient["id"]: self._open_patient_id(pid),
                    variant="ghost",
                    compact=True,
                )
                patient_button.setStyleSheet("text-align: left;")
                recent_card.body.addWidget(patient_button)
        else:
            recent_card.body.addWidget(muted("Cadastre o primeiro paciente para começar."))
        operational.addWidget(recent_card, 1, 0)

        returns_card = Card()
        returns_card.body.addWidget(domain_heading("Próximos retornos", "calendar-days"))
        returns = [a for a in upcoming if a["data"] > today_s]
        if returns:
            for appointment in returns[:6]:
                display = self._display_date(appointment["data"])
                row = QHBoxLayout()
                label = QLabel(f"{display}  •  {appointment['hora']}  •  {appointment['paciente_nome']}")
                label.setWordWrap(True)
                row.addWidget(label, 1)
                row.addWidget(StatusBadge(appointment["status"]))
                returns_card.body.addLayout(row)
        else:
            returns_card.body.addWidget(muted("Nenhum retorno nos próximos 7 dias."))
        operational.addWidget(returns_card, 1, 1)
        v.addLayout(operational)

        insights = QHBoxLayout()
        insights.setSpacing(12)
        distribution = Card()
        distribution.body.addWidget(domain_heading("Objetivos nutricionais", "chart-no-axes-combined"))
        total = sum(objectives.values())
        if objectives and total:
            for name, count in objectives.items():
                distribution.body.addWidget(QLabel(f"{name}: {(count / total * 100):.0f}% ({count})"))
                bar = QProgressBar()
                bar.setObjectName("objectiveBar")
                bar.setRange(0, 100)
                bar.setValue(round(count / total * 100))
                bar.setTextVisible(False)
                bar.setFixedHeight(8)
                bar.setAccessibleName(f"{name}: {count} registros")
                distribution.body.addWidget(bar)
        else:
            distribution.body.addWidget(muted("Os objetivos aparecerão após as consultas guiadas."))
        adherence = Card()
        adherence.body.addWidget(domain_heading("Adesão aos planos", "apple"))
        adherence.body.addWidget(
            EmptyState("Sem dados de adesão", "Sem dados suficientes de acompanhamento para calcular adesão.")
        )
        insights.addWidget(distribution, 1)
        insights.addWidget(adherence, 1)
        v.addLayout(insights)
        v.addStretch()
        return w

    # ---------------------------------------------------------------- patients
    def patients(self):
        w, v = self.page(
            "Pacientes",
            "Prontuário longitudinal, avaliações, planos e evolução em um único workspace.",
        )
        toolbar = TableToolbar("Buscar paciente por nome")
        self.patient_search = toolbar.search
        self.patient_search.setAccessibleName("Buscar paciente por nome")
        self.patient_search_timer = QTimer(w)
        self.patient_search_timer.setSingleShot(True)
        self.patient_search_timer.setInterval(180)
        self.patient_search_timer.timeout.connect(self.refresh_patients)
        self.patient_search.textChanged.connect(self._schedule_patient_search)
        self.patient_search.returnPressed.connect(self.refresh_patients)
        self.show_archived_patients = QCheckBox("Mostrar arquivados")
        self.show_archived_patients.setAccessibleName("Mostrar pacientes arquivados")
        self.show_archived_patients.toggled.connect(self.refresh_patients)
        toolbar.add_action(self.show_archived_patients)
        toolbar.add_action(button("Novo paciente", self.new_patient, variant="secondary"))
        toolbar.add_action(button("Nova consulta", self.new_consultation, variant="primary"))
        v.addWidget(toolbar)

        self.patient_table = QTableWidget(0, 5)
        self.patient_table.setHorizontalHeaderLabels(["ID", "Nome", "Sexo", "Nascimento", "Telefone"])
        self.patient_table.setSelectionBehavior(QAbstractItemView.SelectRows)
        self.patient_table.setSelectionMode(QAbstractItemView.SingleSelection)
        self.patient_table.setAlternatingRowColors(True)
        self.patient_table.setEditTriggers(QAbstractItemView.NoEditTriggers)
        self.patient_table.setAccessibleName("Lista de pacientes")
        self.patient_table.verticalHeader().setVisible(False)
        self.patient_table.setColumnHidden(0, True)
        header = self.patient_table.horizontalHeader()
        header.setSectionResizeMode(0, QHeaderView.ResizeToContents)
        header.setSectionResizeMode(1, QHeaderView.Stretch)
        for column in (2, 3, 4):
            header.setSectionResizeMode(column, QHeaderView.ResizeToContents)
        # itemActivated cobre duplo clique e a tecla Enter sem iniciar edição fictícia.
        self.patient_table.itemActivated.connect(lambda *_: self.open_patient())
        self.patient_count = QLabel("")
        self.patient_count.setObjectName("muted")
        v.addWidget(self.patient_count)
        v.addWidget(self.patient_table, 1)

        self.patient_empty = EmptyState(
            "Nenhum paciente cadastrado",
            "Cadastre o primeiro paciente para iniciar os atendimentos.",
        )
        v.addWidget(self.patient_empty)
        footer = QHBoxLayout()
        footer.addStretch()
        self.open_patient_button = button(
            "Abrir prontuário",
            self.open_patient,
            variant="secondary",
        )
        self.open_patient_button.setEnabled(False)
        self.patient_table.itemSelectionChanged.connect(self._sync_patient_actions)
        footer.addWidget(self.open_patient_button)
        self.remove_patient_button = button("Excluir paciente", self.remove_selected_patient, variant="ghost")
        self.remove_patient_button.setEnabled(False)
        footer.addWidget(self.remove_patient_button)
        self.restore_patient_button = button("Restaurar paciente", self.restore_selected_patient, variant="secondary")
        self.restore_patient_button.setEnabled(False)
        self.restore_patient_button.setVisible(False)
        footer.addWidget(self.restore_patient_button)
        v.addLayout(footer)
        self.refresh_patients()
        return w

    def _schedule_patient_search(self):
        self.patient_table.clearSelection()
        self.patient_table.setEnabled(False)
        self.patient_search_timer.start()

    def refresh_patients(self):
        if hasattr(self, "patient_search_timer"):
            self.patient_search_timer.stop()
            self.patient_table.setEnabled(True)
        if hasattr(self, "patient_table"):
            # Uma busca/atualização nunca deve herdar a seleção de outro paciente.
            self.patient_table.clearSelection()
        super().refresh_patients()
        if not hasattr(self, "patient_table"):
            return
        count = self.patient_table.rowCount()
        query = self.patient_search.text().strip() if hasattr(self, "patient_search") else ""
        if hasattr(self, "patient_count"):
            self.patient_count.setText(
                f"{count} {'paciente encontrado' if count == 1 else 'pacientes encontrados'}"
                if query else f"{count} {'paciente cadastrado' if count == 1 else 'pacientes cadastrados'}"
            )
        if hasattr(self, "patient_empty"):
            if query:
                self.patient_empty.set_content(
                    "Nenhum resultado para a busca",
                    "Verifique o nome ou limpe a busca para ver todos os pacientes.",
                )
            else:
                self.patient_empty.set_content(
                    "Nenhum paciente cadastrado",
                    "Cadastre o primeiro paciente para iniciar os atendimentos.",
                )
        self._sync_patient_actions()

    def _sync_patient_actions(self):
        if not hasattr(self, "patient_table"):
            return
        selected = self.patient_table.isEnabled() and self._has_patient_selection()
        archived = bool(
            getattr(self, "show_archived_patients", None)
            and self.show_archived_patients.isChecked()
        )
        if hasattr(self, "open_patient_button"):
            self.open_patient_button.setEnabled(selected and not archived)
        if hasattr(self, "remove_patient_button"):
            self.remove_patient_button.setEnabled(selected and not archived)
            self.remove_patient_button.setVisible(not archived)
        if hasattr(self, "restore_patient_button"):
            self.restore_patient_button.setEnabled(selected and archived)
            self.restore_patient_button.setVisible(archived)

    def _selected_patient(self):
        if not self.patient_table.isEnabled() or not self._has_patient_selection():
            return None
        row = self.patient_table.currentRow()
        return int(self.patient_table.item(row, 0).text())

    def remove_selected_patient(self):
        pid = self._selected_patient()
        if pid is None:
            return
        try:
            patient = self.pr.get(pid)
            if not patient:
                raise ValueError("Paciente não localizado.")
            if self.pr.can_delete(pid):
                heading = "Excluir paciente"
                message = (
                    f"Excluir definitivamente o cadastro de {patient['nome']}?\n\n"
                    "Nenhum atendimento ou prontuário foi encontrado. "
                    "A exclusão do cadastro não poderá ser desfeita."
                )
            else:
                heading = "Arquivar paciente"
                message = (
                    f"{patient['nome']} possui dados clínicos ou registros associados.\n\n"
                    "Para proteger o prontuário, ele será arquivado, não apagado. "
                    "Será possível restaurá-lo usando Mostrar arquivados. Continuar?"
                )
            confirmation = QMessageBox.question(
                self, heading, message, QMessageBox.Yes | QMessageBox.No, QMessageBox.No
            )
            if confirmation != QMessageBox.Yes:
                return
            outcome = self.pr.remove(pid)
            self.refresh_patients()
            QMessageBox.information(
                self,
                "Paciente",
                "Cadastro excluído com segurança." if outcome == "deleted"
                else "Paciente arquivado. O prontuário foi preservado.",
            )
        except Exception as exc:
            QMessageBox.warning(self, "Paciente", str(exc))

    def restore_selected_patient(self):
        pid = self._selected_patient()
        if pid is None:
            return
        try:
            self.pr.restore(pid)
            self.refresh_patients()
            QMessageBox.information(self, "Paciente", "Paciente restaurado com o histórico preservado.")
        except Exception as exc:
            QMessageBox.warning(self, "Paciente", str(exc))

    def _has_patient_selection(self):
        return (
            hasattr(self, "patient_table")
            and bool(self.patient_table.selectedItems())
            and self.patient_table.item(self.patient_table.currentRow(), 0) is not None
        )

    def open_patient(self):
        if not self.patient_table.isEnabled() or not self._has_patient_selection():
            return
        if hasattr(self, "show_archived_patients") and self.show_archived_patients.isChecked():
            return  # Somente restauração é permitida na visualização de arquivados.
        row = self.patient_table.currentRow()
        self._open_patient_id(int(self.patient_table.item(row, 0).text()))
        self.refresh_patients()

    def _open_patient_id(self, patient_id):
        from .refined_patient_dialog import RefinedPatientDialog

        RefinedPatientDialog(int(patient_id), self).exec()

    # ------------------------------------------------------------------ agenda
    def agenda(self):
        w, v = self.page(
            "Agenda",
            "Selecione uma data e acompanhe consultas, retornos e status com filtros compactos.",
        )
        split = QHBoxLayout()
        split.setSpacing(12)
        self.ag_calendar = QCalendarWidget()
        self.ag_calendar.setObjectName("agendaCalendar")
        self.ag_calendar.setGridVisible(False)
        self.ag_calendar.setLocale(QLocale(QLocale.Portuguese, QLocale.Brazil))
        self.ag_calendar.setVerticalHeaderFormat(QCalendarWidget.NoVerticalHeader)
        self.ag_calendar.setHorizontalHeaderFormat(QCalendarWidget.ShortDayNames)
        self.ag_calendar.setFixedSize(340, 270)
        self.ag_calendar.setSelectedDate(QDate.currentDate())
        self.ag_calendar.selectionChanged.connect(self._agenda_calendar_changed)
        calendar_panel = QVBoxLayout()
        calendar_panel.setSpacing(6)
        calendar_panel.addWidget(self.ag_calendar, 0, Qt.AlignTop)
        quick = QHBoxLayout()
        for label, days in (("Hoje", 1), ("7 dias", 7), ("30 dias", 30)):
            action = button(label, lambda checked=False, n=days: self._agenda_quick_range(n), variant="secondary", compact=True)
            action.setToolTip(f"Exibir {days} dia(s), a partir de hoje")
            quick.addWidget(action)
        calendar_panel.addLayout(quick)
        calendar_panel.addStretch()
        split.addLayout(calendar_panel)

        right = QVBoxLayout()
        right.setSpacing(10)
        filters = QFrame()
        filters.setObjectName("tableToolbar")
        filter_layout = QHBoxLayout(filters)
        filter_layout.setContentsMargins(10, 8, 10, 8)
        filter_layout.setSpacing(8)

        self.ag_start = QDateEdit()
        self.ag_start.setCalendarPopup(True)
        self.ag_start.setDisplayFormat("dd/MM/yyyy")
        self.ag_start.setDate(QDate.currentDate())
        self.ag_end = QDateEdit()
        self.ag_end.setCalendarPopup(True)
        self.ag_end.setDisplayFormat("dd/MM/yyyy")
        self.ag_end.setDate(QDate.currentDate().addDays(30))
        self.ag_status = QComboBox()
        self.ag_status.addItems(["Todos", "Agendada", "Realizada", "Faltou", "Cancelada", "Remarcada"])

        for label_text, control in (
            ("De", self.ag_start),
            ("Até", self.ag_end),
            ("Status", self.ag_status),
        ):
            cell = QWidget()
            cell_layout = QVBoxLayout(cell)
            cell_layout.setContentsMargins(0, 0, 0, 0)
            cell_layout.setSpacing(3)
            label = QLabel(label_text)
            label.setObjectName("fieldLabel")
            label.setBuddy(control)
            control.setAccessibleName(f"Agenda: {label_text}")
            cell_layout.addWidget(label)
            cell_layout.addWidget(control)
            filter_layout.addWidget(cell)
        filter_layout.addStretch()
        filter_layout.addWidget(button("Filtrar", self.refresh_agenda, variant="secondary"))
        filter_layout.addWidget(button("Agendar", self.new_appointment, variant="primary"))
        filters.setSizePolicy(QSizePolicy.Preferred, QSizePolicy.Fixed)
        right.addWidget(filters)
        self.agenda_feedback = QLabel("")
        self.agenda_feedback.setObjectName("agendaFilterFeedback")
        self.agenda_feedback.setWordWrap(True)
        self.agenda_feedback.setVisible(False)
        right.addWidget(self.agenda_feedback)
        self.agenda_count = muted("")
        right.addWidget(self.agenda_count)

        self.ag_table = QTableWidget(0, 7)
        self.ag_table.setHorizontalHeaderLabels(["ID", "Data", "Hora", "Paciente", "Tipo", "Status", "Duração"])
        self.ag_table.setSelectionBehavior(QAbstractItemView.SelectRows)
        self.ag_table.setSelectionMode(QAbstractItemView.SingleSelection)
        self.ag_table.setAlternatingRowColors(True)
        self.ag_table.setEditTriggers(QAbstractItemView.NoEditTriggers)
        self.ag_table.setAccessibleName("Consultas da agenda")
        self.ag_table.verticalHeader().setVisible(False)
        self.ag_table.setColumnHidden(0, True)
        ag_header = self.ag_table.horizontalHeader()
        ag_header.setSectionResizeMode(QHeaderView.ResizeToContents)
        ag_header.setSectionResizeMode(3, QHeaderView.Stretch)
        ag_header.setSectionResizeMode(5, QHeaderView.Fixed)
        self.ag_table.setColumnWidth(5, 120)
        self.ag_table.verticalHeader().setDefaultSectionSize(38)
        right.addWidget(self.ag_table, 1)

        self.agenda_empty = EmptyState(
            "Nenhuma consulta no período",
            "Selecione outra data ou agende uma nova consulta.",
        )
        right.addWidget(self.agenda_empty, 1)
        self.agenda_selection_hint = QLabel("Selecione uma consulta para alterar o status.")
        self.agenda_selection_hint.setObjectName("muted")
        right.addWidget(self.agenda_selection_hint)
        actions = QHBoxLayout()
        self.agenda_status_buttons = {}
        for status in ["Realizada", "Faltou", "Cancelada", "Remarcada"]:
            action = button(
                status,
                lambda checked=False, current=status: self.set_appointment_status(current),
                variant="secondary",
                compact=True,
                tone=status_tone(status),
            )
            action.setEnabled(False)
            actions.addWidget(action)
            self.agenda_status_buttons[status] = action
        actions.addStretch()
        right.addLayout(actions)
        self.ag_table.itemSelectionChanged.connect(self._update_agenda_actions)
        split.addLayout(right, 3)
        v.addLayout(split, 1)
        self.refresh_agenda()
        return w

    def _agenda_quick_range(self, days: int):
        today = QDate.currentDate()
        with QSignalBlocker(self.ag_calendar):
            self.ag_calendar.setSelectedDate(today)
        self.ag_start.setDate(today)
        self.ag_end.setDate(today.addDays(max(1, days) - 1))
        self.refresh_agenda()

    def _agenda_calendar_changed(self):
        chosen = self.ag_calendar.selectedDate()
        if isinstance(self.ag_start, QDateEdit):
            self.ag_start.setDate(chosen)
            self.ag_end.setDate(chosen)
        else:
            value = chosen.toString("yyyy-MM-dd")
            self.ag_start.setText(value)
            self.ag_end.setText(value)
        self.refresh_agenda()

    def refresh_agenda(self):
        if not hasattr(self, "ag_table"):
            return
        start = self._agenda_filter_date(self.ag_start)
        end = self._agenda_filter_date(self.ag_end)
        status = None if self.ag_status.currentText() == "Todos" else self.ag_status.currentText()
        rows = []
        error = ""
        if end < start:
            error = "A data final deve ser igual ou posterior à data inicial."
        else:
            try:
                rows = self.ag.list(start, end, status)
            except Exception:
                error = "Não foi possível carregar a agenda. Tente filtrar novamente."
        # Impede que uma seleção antiga altere outra consulta após mudar filtros.
        self.ag_table.clearSelection()
        self.ag_table.setRowCount(len(rows))
        self.ag_table.setVisible(bool(rows))
        self.agenda_feedback.setText(error)
        self.agenda_feedback.setVisible(bool(error))
        if hasattr(self, "agenda_count"):
            self.agenda_count.setText(f"{len(rows)} {'consulta' if len(rows) == 1 else 'consultas'} no período" if not error else "")
        if hasattr(self, "agenda_empty"):
            self.agenda_empty.setVisible(not rows and not error)
        for row_index, appointment in enumerate(rows):
            values = [
                appointment["id"],
                self._display_date(appointment["data"]),
                appointment["hora"],
                appointment["paciente_nome"],
                appointment["tipo"],
                appointment["status"],
                appointment["duracao_min"],
            ]
            for column, value in enumerate(values):
                cell = item("" if column == 5 else value)
                if column == 5:
                    # O texto visível é o badge; o item guarda o valor só para leitores de tela.
                    cell.setData(Qt.AccessibleTextRole, str(value))
                self.ag_table.setItem(row_index, column, cell)
            holder = QWidget()
            holder_layout = QHBoxLayout(holder)
            holder_layout.setContentsMargins(6, 0, 6, 0)
            badge = StatusBadge(appointment["status"])
            badge.setFixedHeight(24)
            holder_layout.addWidget(badge, 0, Qt.AlignVCenter)
            self.ag_table.setCellWidget(row_index, 5, holder)
        self._update_agenda_actions()

    def _has_agenda_selection(self):
        return (
            hasattr(self, "ag_table")
            and bool(self.ag_table.selectedItems())
            and self.ag_table.item(self.ag_table.currentRow(), 0) is not None
        )

    def _update_agenda_actions(self):
        if not hasattr(self, "agenda_status_buttons"):
            return
        selected = self._has_agenda_selection()
        for action in self.agenda_status_buttons.values():
            action.setEnabled(selected)
        if selected:
            row = self.ag_table.currentRow()
            patient = self.ag_table.item(row, 3)
            self.agenda_selection_hint.setText(
                f"Consulta selecionada: {patient.text() if patient else 'paciente'}."
            )
        else:
            self.agenda_selection_hint.setText("Selecione uma consulta para alterar o status.")

    def set_appointment_status(self, status):
        if not self._has_agenda_selection():
            return
        if status in {"Cancelada", "Faltou"}:
            row = self.ag_table.currentRow()
            patient = self.ag_table.item(row, 3)
            name = patient.text() if patient else "esta consulta"
            choice = QMessageBox.question(
                self,
                "Confirmar status da consulta",
                f"Marcar a consulta de {name} como {status.lower()}?",
                QMessageBox.Yes | QMessageBox.No,
                QMessageBox.No,
            )
            if choice != QMessageBox.Yes:
                return
        result = super().set_appointment_status(status)
        self._set_search_feedback(f"Consulta marcada como {status.lower()}.")
        return result

    @staticmethod
    def _agenda_filter_date(widget) -> str:
        if isinstance(widget, QDateEdit):
            return widget.date().toString("yyyy-MM-dd")
        return widget.text().strip()

    @staticmethod
    def _display_date(value) -> str:
        raw = str(value or "")
        try:
            return datetime.strptime(raw[:10], "%Y-%m-%d").strftime("%d/%m/%Y")
        except ValueError:
            return raw

    # ---------------------------------------------------------------- recipes
    def recipes(self):
        w, v = self.page(
            "Receitas",
            "Cadastre a receita em um workspace compacto e gerencie ingredientes na mesma tela.",
        )
        top = QHBoxLayout()
        top.setSpacing(12)

        data_section = FormSection("Dados da receita", "Informações usadas na biblioteca e nos planos alimentares.")
        form_grid = FormGrid(columns=2)
        self.rec_name = QLineEdit()
        self.rec_name.setPlaceholderText("Nome da receita")
        self.rec_category = QLineEdit()
        self.rec_category.setPlaceholderText("Ex.: lanche, almoço, sobremesa")
        self.rec_tags = QLineEdit()
        self.rec_tags.setPlaceholderText("proteica, rápida, vegetariana…")
        self.rec_serv = QLineEdit("1")
        form_grid.add_field("Nome", self.rec_name)
        form_grid.add_field("Categoria", self.rec_category)
        form_grid.add_field("Tags", self.rec_tags)
        form_grid.add_field("Porções", self.rec_serv)
        data_section.body.addWidget(form_grid)
        top.addWidget(data_section, 1)

        method_section = FormSection("Modo de preparo", "Mantenha as instruções objetivas e reproduzíveis.")
        self.rec_method = QTextEdit()
        self.rec_method.setPlaceholderText("Descreva o modo de preparo")
        self.rec_method.setMinimumHeight(128)
        method_section.body.addWidget(self.rec_method, 1)
        top.addWidget(method_section, 1)
        v.addLayout(top)

        create_row = QHBoxLayout()
        create_row.addStretch()
        create_row.addWidget(button("Criar receita", self.create_recipe, variant="primary"))
        v.addLayout(create_row)

        self.rec_table = QTableWidget(0, 7)
        self.rec_table.setHorizontalHeaderLabels(
            ["ID", "Nome", "Categoria", "Tags", "Porções", "kcal/porção", "Proteína/porção"]
        )
        self.rec_table.setSelectionBehavior(QAbstractItemView.SelectRows)
        self.rec_table.setSelectionMode(QAbstractItemView.SingleSelection)
        self.rec_table.setAlternatingRowColors(True)
        self.rec_table.verticalHeader().setVisible(False)
        rec_header = self.rec_table.horizontalHeader()
        rec_header.setSectionResizeMode(QHeaderView.ResizeToContents)
        rec_header.setSectionResizeMode(1, QHeaderView.Stretch)
        v.addWidget(self.rec_table, 1)

        ingredient_section = FormSection(
            "Ingredientes",
            "Selecione uma receita acima, busque o alimento e informe a quantidade em gramas.",
        )
        ingredient_row = QHBoxLayout()
        self.rec_food = QLineEdit()
        self.rec_food.setPlaceholderText("Buscar ingrediente")
        self.rec_grams = QLineEdit("100")
        self.rec_grams.setMaximumWidth(130)
        ingredient_row.addWidget(self.rec_food, 1)
        ingredient_row.addWidget(self.rec_grams)
        ingredient_row.addWidget(button("Adicionar ingrediente", self.add_recipe_ingredient, variant="secondary"))
        ingredient_section.body.addLayout(ingredient_row)
        v.addWidget(ingredient_section)
        self.refresh_recipes()
        return w

    def refresh_recipes(self):
        if not hasattr(self, "rec_table"):
            return
        rows = self.rr.list()
        self.rec_table.setRowCount(len(rows))
        for row_index, recipe in enumerate(rows):
            nutrients = recipe_nutrient_details(recipe["id"], self.rr)
            values = [
                recipe["id"],
                recipe["nome"],
                recipe["categoria"] or "",
                recipe["tags"] or "",
                recipe["porcoes"],
                display_nutrient(nutrients.get('kcal'), 1),
                display_nutrient(nutrients.get('proteina'), 1),
            ]
            for column, value in enumerate(values):
                self.rec_table.setItem(row_index, column, item(value))
