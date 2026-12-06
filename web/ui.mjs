export function el(tag, text = "", className = "") {
    const node = document.createElement(tag);
    if (text !== "" && text != null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
}

export function button(label, onClick, className = "") {
    const node = el("button", label, className);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
}

export function layout(className, ...children) {
    const node = el("div", "", className);
    node.append(...children);
    return node;
}
export const toolbar = (...children) => layout("toolbar", ...children);
export const grid = (...children) => layout("grid", ...children);
export const muted = text => el("p", text, "muted");

export function card(title, ...children) {
    const node = el("section", "", "card");
    node.append(el("h2", title), ...children);
    return node;
}
export function heading(title, subtitle) {
    return layout("heading", el("h1", title), ...(subtitle ? [muted(subtitle)] : []));
}

export function table(headers, rows) {
    const wrap = el("div", "", "tablewrap"), report = el("table");
    const head = el("thead"), labels = el("tr"), body = el("tbody");
    report.setAttribute("role", "table");
    head.setAttribute("role", "rowgroup");
    body.setAttribute("role", "rowgroup");
    labels.setAttribute("role", "row");
    for (const header of headers) {
        const label = el("th", header);
        label.scope = "col";
        label.setAttribute("role", "columnheader");
        labels.append(label);
    }
    head.append(labels);
    for (const row of rows) {
        const line = el("tr");
        line.setAttribute("role", "row");
        for (const [index, value] of row.entries()) {
            const cell = el("td");
            cell.setAttribute("role", "cell");
            if (headers[index]) cell.dataset.label = headers[index];
            if (value instanceof Node) cell.append(value);
            else cell.textContent = value == null || value === "" ? "—" : String(value);
            line.append(cell);
        }
        body.append(line);
    }
    if (!rows.length) {
        const line = el("tr"), cell = el("td", "Nenhum registro encontrado.", "muted");
        line.setAttribute("role", "row");
        cell.setAttribute("role", "cell");
        cell.colSpan = headers.length;
        line.append(cell);
        body.append(line);
    }
    report.append(head, body);
    wrap.append(report);
    return wrap;
}

export function field(name, labelText, type = "text", settings = {}) {
    const label = el("label", labelText);
    const control = el(type === "select" ? "select" : type === "textarea" ? "textarea" : "input");
    control.name = name;
    if (type === "select") control.setAttribute("aria-label",labelText);
    if (control.matches("input")) control.type = type;
    for (const [key, value] of Object.entries(settings)) {
        if (key === "options") {
            for (const item of value) {
                const [id, text] = Array.isArray(item) ? item : [item, item];
                const option = el("option", text);
                option.value = id;
                control.append(option);
            }
        } else if (key in control) {
            control[key] = value;
        }
    }
    label.append(control);
    if (type === "textarea" || type === "file") label.classList.add("wide");
    if (type === "checkbox") label.classList.add("check-field","wide");
    return label;
}

export function data(form) {
    const out = {};
    for (const control of form.elements) {
        if (!control.name || control.disabled) continue;
        if (control.type === "file") out[control.name] = control.files[0];
        else if (control.type === "checkbox") out[control.name] = control.checked;
        else if (control.type === "number") out[control.name] = control.value === "" ? null : Number(control.value);
        else out[control.name] = control.value.trim();
    }
    return out;
}

export function edit(title, fields, onSave, submitLabel = "Salvar") {
    const dialog = el("dialog"), form = el("form"), fieldsGrid = layout("fields", ...fields);
    const message = el("p", "", "error"), submit = el("button", submitLabel, "primary");
    message.setAttribute("role", "alert");
    submit.type = "submit";
    const cancel = button("Cancelar", () => dialog.close());
    form.append(el("h2", title), fieldsGrid, message, toolbar(cancel, submit));
    dialog.append(form);
    dialog.addEventListener("close", () => dialog.remove(), {once: true});
    dialog.addEventListener("cancel", event => {if (submit.disabled) event.preventDefault();});
    form.addEventListener("submit", async event => {
        event.preventDefault();
        message.textContent = "";
        submit.disabled = cancel.disabled = true;
        try {
            await onSave(data(form));
            dialog.close();
        } catch (error) {
            message.textContent = error.message;
        } finally {
            submit.disabled = cancel.disabled = false;
        }
    });
    document.body.append(dialog);
    dialog.showModal();
}

export const vals = record => record?.payload?.values ?? {};
export const refs = record => record?.payload?.refs ?? {};
export const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value || "") ? value.split("-").reverse().join("/") : value || "—";
export const num = value => value == null ? "—" : new Intl.NumberFormat("pt-BR", {maximumFractionDigits: 2}).format(value);
export const day = (value = new Date()) => [value.getFullYear(), String(value.getMonth() + 1).padStart(2,"0"), String(value.getDate()).padStart(2,"0")].join("-");
export const byDate = (a, b) => String(vals(b).data ?? vals(b).event_date ?? "").localeCompare(String(vals(a).data ?? vals(a).event_date ?? ""));
