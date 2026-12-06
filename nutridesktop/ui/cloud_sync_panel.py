from concurrent.futures import ThreadPoolExecutor

from PySide6.QtCore import QTimer
from PySide6.QtWidgets import QCheckBox, QFormLayout, QLabel, QLineEdit, QPushButton, QVBoxLayout, QWidget

from nutridesktop.services.cloud_sync import DesktopSync, SyncProblem


class CloudSyncPanel(QWidget):
    def __init__(self, db, parent=None):
        super().__init__(parent)
        self.sync = DesktopSync(db)
        self.session = None
        self.task = None
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="nutridesk-sync")
        self.username = QLineEdit()
        self.username.setMaxLength(32)
        self.password = QLineEdit()
        self.password.setEchoMode(QLineEdit.Password)
        self.automatic = QCheckBox("Sincronizar automaticamente enquanto a sessão estiver aberta")
        self.automatic.setChecked(True)
        self.automatic.setEnabled(False)
        self.status = QLabel("Entre para vincular este banco SQLite à sua conta.")
        self.status.setWordWrap(True)
        self.login = QPushButton("Entrar e vincular")
        self.register = QPushButton("Criar conta e vincular")
        self.refresh = QPushButton("Sincronizar agora")
        self.logout = QPushButton("Sair da conta")
        self.login.clicked.connect(lambda: self.authenticate(False))
        self.register.clicked.connect(lambda: self.authenticate(True))
        self.refresh.clicked.connect(self.synchronize)
        self.logout.clicked.connect(self.sign_out)

        layout = QVBoxLayout(self)
        info = QLabel("Após o vínculo, registros clínicos e arquivos gerenciados ficam disponíveis na web. "
                      "O desktop salva no SQLite mesmo quando a conexão cai.")
        info.setWordWrap(True)
        layout.addWidget(info)
        form = QFormLayout()
        form.addRow("Usuário", self.username)
        form.addRow("Senha", self.password)
        layout.addLayout(form)
        for widget in (self.login, self.register, self.automatic, self.refresh, self.logout, self.status):
            layout.addWidget(widget)
        layout.addStretch()

        self.poll = QTimer(self, interval=150)
        self.poll.timeout.connect(self.complete)
        self.periodic = QTimer(self, interval=45000)
        self.periodic.timeout.connect(self.auto_sync)
        self.periodic.start()
        self.update_controls()

    def update_controls(self):
        busy, online = self.task is not None, self.session is not None
        for widget in (self.username, self.password, self.login, self.register):
            widget.setEnabled(not busy and not online)
        for widget in (self.refresh, self.logout, self.automatic):
            widget.setEnabled(not busy and online)

    def run(self, action, callback, message):
        if self.task:
            return
        self.status.setText(message)
        self.callback = callback
        self.task = self.pool.submit(action)
        self.update_controls()
        self.poll.start()

    def complete(self):
        if not self.task or not self.task.done():
            return
        self.poll.stop()
        task, self.task = self.task, None
        self.update_controls()
        try:
            self.callback(task.result())
        except SyncProblem as error:
            self.status.setText(str(error))
        except Exception:
            self.status.setText("Não foi possível concluir a sincronização. Os dados locais continuam no SQLite.")

    def authenticate(self, create):
        username, password = self.username.text(), self.password.text()
        self.password.clear()

        def connect():
            session = self.sync.client.authenticate(username, password, register=create)
            self.sync.link(session)
            return session

        def connected(session):
            self.session = session
            self.update_controls()
            self.synchronize()

        self.run(connect, connected, "Vinculando este banco ao consultório…")

    def synchronize(self):
        session = self.session
        if session:
            def synced(counts):
                sent, received = counts
                self.status.setText(f"Conta {session.username} · {sent} enviados · {received} recebidos."+(" Diário do portal não atualizado." if getattr(self.sync,"portal_cache_error",False) else ""))
            self.run(lambda: self.sync.sync(session), synced, "Sincronizando alterações…")

    def auto_sync(self):
        if self.automatic.isChecked():
            self.synchronize()

    def sign_out(self):
        session, self.session = self.session, None
        if session:
            self.run(lambda: self.sync.client.request("/account/logout", session=session, method="POST"),
                     lambda _: self.status.setText("Sessão encerrada. O vínculo e o SQLite continuam neste computador."),
                     "Encerrando sessão…")
