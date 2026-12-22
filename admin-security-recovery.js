(() => {
  "use strict";
  const endpoint = "/api/admin/security-recovery";
  const form = document.getElementById("audit-form");
  const status = document.getElementById("audit-status");
  const list = document.getElementById("audit-list");
  const filter = document.getElementById("audit-filter");
  let data = null;
  let view = "overview";
  let selected = null;

  async function request(url, options = {}) {
    const response = await fetch(url, { cache: "no-store", ...options });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
    return result;
  }
  function record(key) {
    return data.records.find((row) => row.record_key === key);
  }
  function recoveryEntries() {
    const builtIn = data.recoveryItems.map((item) => ({ ...item, key: `recovery:${item.id}` }));
    return builtIn.concat(data.records.filter((row) => row.kind === "recovery" && row.record_key.startsWith("recovery:custom-"))
      .map((row) => ({ id: row.record_key.slice("recovery:".length), key: row.record_key, title: row.details.title })));
  }
  function select(kind, item) {
    const row = item?.key ? record(item.key) : null;
    selected = { kind, item, row };
    form.reset();
    const details = row?.details || {};
    for (const field of ["title", "status", "verification", "progress", "classification", "reviewDate", "nextReview", "evidence", "findings", "remediation", "testing", "justification"]) {
      if (details[field] !== undefined) form.elements.namedItem(field).value = details[field];
    }
    if (!details.title) form.elements.title.value = item?.title || "";
    document.getElementById("audit-title-label").hidden = kind !== "recovery";
    document.getElementById("audit-classification-label").hidden = kind !== "recovery";
    document.getElementById("audit-description").textContent = item
      ? [item.id, item.title, item.category, item.frequency ? `Review: ${item.frequency}` : "", item.context].filter(Boolean).join(" — ")
      : "New recovery item";
    document.getElementById("audit-meta").textContent = row
      ? `Version ${row.version}; last reviewed by ${row.updated_by} at ${new Date(row.updated_at).toLocaleString("en-NZ")}.` : "Not yet reviewed";
    form.hidden = false;
  }
  function renderList() {
    list.replaceChildren();
    form.hidden = true;
    selected = null;
    const entries = view === "controls"
      ? data.controls.filter((item) => !filter.value || item.category === filter.value)
        .map((item) => ({ ...item, key: `control:${item.id}` }))
      : recoveryEntries();
    for (const item of entries) {
      const row = record(item.key);
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `${item.id} — ${item.title} (${row?.details?.status || "not-reviewed"})`;
      button.addEventListener("click", () => select(view === "controls" ? "control" : "recovery", item));
      list.append(button);
    }
  }
  function render() {
    const ready = Boolean(data);
    document.getElementById("audit-overview").hidden = !ready || view !== "overview";
    document.getElementById("audit-editor").hidden = !ready || !["controls", "recovery"].includes(view);
    document.getElementById("audit-history-section").hidden = !ready || view !== "history";
    if (!ready) return;
    const reviewed = data.controls.filter((item) => record(`control:${item.id}`)).length;
    document.getElementById("audit-summary").textContent =
      `${reviewed} of ${data.controls.length} controls have review records. An entry alone does not establish that a control is effective.`;
    if (view === "history") {
      const history = data.records.flatMap((row) => (row.history || []).map((entry) => ({
        record: row.record_key, ...entry
      }))).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      document.getElementById("audit-history").textContent = history.length ? JSON.stringify(history, null, 2) : "No earlier versions recorded.";
    }
    if (["controls", "recovery"].includes(view)) {
      document.getElementById("audit-heading").textContent = view === "controls" ? "Audit Checklist" : "Disaster Recovery Register";
      document.getElementById("audit-filter-label").hidden = view !== "controls";
      document.getElementById("audit-new").hidden = view !== "recovery";
      renderList();
    }
  }
  async function load() {
    status.textContent = "Loading security records...";
    try {
      data = await request(endpoint);
      const category = filter.value;
      filter.replaceChildren(new Option("All categories", ""));
      for (const name of new Set(data.controls.map((item) => item.category))) filter.add(new Option(name, name));
      filter.value = category;
      render();
      status.textContent = "Security records loaded.";
      return true;
    } catch (error) {
      data = null;
      render();
      status.textContent = error.message;
      return false;
    }
  }
  document.querySelectorAll("[data-audit-view]").forEach((button) => {
    button.addEventListener("click", () => { view = button.dataset.auditView; render(); });
  });
  filter.addEventListener("change", renderList);
  document.getElementById("audit-new").addEventListener("click", () => select("recovery", null));
  document.getElementById("audit-reload").addEventListener("click", () => { void load(); });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selected) return;
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      const values = Object.fromEntries(new FormData(form));
      values.noSecrets = form.elements.noSecrets.checked;
      const item = selected.item;
      const isNew = !item;
      if (!isNew) values.version = selected.row?.version || 0;
      const url = isNew ? endpoint : `${endpoint}/${selected.kind}/${encodeURIComponent(item.id)}`;
      await request(url, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values)
      });
      if (await load()) status.textContent = "Review saved. Earlier versions are retained.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  window.addEventListener("hub-auth-state-changed", () => { void load(); });
  void load();
})();
