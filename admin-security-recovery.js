function buildSecurityOverview(data, notices, today) {
  const records = new Map(data.records.map((row) => [row.record_key, row]));
  const controls = data.controls.map((item) => records.get(`control:${item.id}`));
  const reviewed = controls.filter((row) => row && row.details?.status !== "not-reviewed").length;
  const verified = controls.filter((row) =>
    row?.details?.status === "satisfied" && row.details.verification === "independently-verified").length;
  const accepted = data.records.filter((row) =>
    ["control", "recovery"].includes(row.kind) && row.details?.status === "accepted-risk").length;
  const due = data.records.filter((row) => ["control", "recovery"].includes(row.kind)
    && row.details?.status !== "not-applicable" && /^\d{4}-\d{2}-\d{2}$/.test(row.details?.nextReview || "")
    && row.details.nextReview <= today);
  const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
  const openNotices = notices === null ? null : notices.filter((row) =>
    ["verification-required", "in-progress"].includes(row.details?.status))
    .sort((a, b) => (severityOrder[a.details?.severity] ?? 4) - (severityOrder[b.details?.severity] ?? 4));
  const recent = data.records.filter((row) => ["control", "recovery"].includes(row.kind))
    .slice().sort((a, b) => (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0));
  return { reviewed, verified, unreviewed: data.controls.length - reviewed, accepted, due, openNotices, recent };
}

(() => {
  "use strict";
  const endpoint = "/api/admin/security-recovery";
  const form = document.getElementById("audit-form");
  const status = document.getElementById("audit-status");
  const list = document.getElementById("audit-list");
  const filter = document.getElementById("audit-filter");
  let data = null;
  let notices = null;
  let noticesError = "";
  let loadVersion = 0;
  let view = "overview";
  let selected = null;

  async function request(url, options = {}) {
    const response = await fetch(url, { cache: "no-store", ...options });
    const result = await response.json();
    if (!response.ok) throw new Error(result?.error || `Request failed (${response.status}).`);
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
  function localDate() {
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  }
  function recordItem(row) {
    if (row.kind === "control") {
      const item = data.controls.find((entry) => `control:${entry.id}` === row.record_key);
      return item ? { ...item, key: row.record_key } : null;
    }
    return recoveryEntries().find((item) => item.key === row.record_key) || null;
  }
  function openRecord(row) {
    const item = recordItem(row);
    if (!item) {
      status.textContent = "This review no longer has a matching control or recovery item.";
      return;
    }
    view = row.kind === "control" ? "controls" : "recovery";
    filter.value = "";
    render();
    select(row.kind, item);
  }
  function renderOverview() {
    const summary = buildSecurityOverview(data, notices, localDate());
    document.getElementById("audit-control-count").textContent = `${data.controls.length} audit controls`;
    document.getElementById("audit-verified").textContent = summary.verified;
    document.getElementById("audit-unreviewed").textContent = summary.unreviewed;
    document.getElementById("audit-open-notices").textContent = summary.openNotices === null ? "Unavailable" : summary.openNotices.length;
    document.getElementById("audit-accepted").textContent = summary.accepted;
    document.getElementById("audit-summary").textContent =
      `${summary.reviewed} of ${data.controls.length} controls have been reviewed or marked not applicable. A record is not proof that a control is effective.`;

    const categories = document.getElementById("audit-categories");
    categories.replaceChildren();
    const categoryCounts = new Map();
    for (const control of data.controls) categoryCounts.set(control.category, (categoryCounts.get(control.category) || 0) + 1);
    for (const [category, count] of categoryCounts) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      const label = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = category;
      const countLabel = document.createElement("small");
      countLabel.textContent = `${count} control${count === 1 ? "" : "s"}`;
      const arrow = document.createElement("span");
      arrow.className = "security-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "→";
      label.append(title, countLabel);
      button.append(label, arrow);
      button.addEventListener("click", () => { view = "controls"; filter.value = category; render(); });
      item.append(button);
      categories.append(item);
    }

    const attention = document.getElementById("audit-attention");
    attention.replaceChildren();
    if (noticesError) {
      const item = document.createElement("li");
      item.textContent = `Vulnerability notices could not be loaded: ${noticesError}`;
      attention.append(item);
    } else {
      for (const notice of summary.openNotices.slice(0, 3)) {
        const item = document.createElement("li");
        const title = document.createElement("strong");
        title.textContent = notice.details.title;
        const detail = document.createElement("small");
        detail.textContent = `${notice.details.severity} — ${notice.details.status.replace(/-/g, " ")}`;
        item.append(title, detail);
        attention.append(item);
      }
    }
    if (summary.due.length) {
      const item = document.createElement("li");
      item.textContent = `${summary.due.length} control or recovery review${summary.due.length === 1 ? " is" : "s are"} due.`;
      attention.append(item);
    }
    if (!attention.children.length) {
      const item = document.createElement("li");
      item.textContent = "No open notices or due reviews are recorded. Unreviewed controls may still need attention.";
      attention.append(item);
    }

    const activity = document.getElementById("audit-activity");
    activity.replaceChildren();
    const recent = summary.recent.filter((row) => recordItem(row)).slice(0, 5);
    for (const row of recent) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "security-link-button";
      button.textContent = recordItem(row).title;
      button.addEventListener("click", () => openRecord(row));
      const date = document.createElement("small");
      date.textContent = Number.isFinite(Date.parse(row.updated_at))
        ? new Date(row.updated_at).toLocaleDateString("en-NZ") : "Review date unavailable";
      item.append(button, date);
      activity.append(item);
    }
    if (!recent.length) {
      const item = document.createElement("li");
      item.textContent = "No audit activity recorded yet.";
      activity.append(item);
    }
  }
  function render() {
    const ready = Boolean(data);
    document.getElementById("audit-overview").hidden = !ready || view !== "overview";
    document.getElementById("audit-editor").hidden = !ready || !["controls", "recovery"].includes(view);
    document.getElementById("audit-history-section").hidden = !ready || view !== "history";
    document.querySelectorAll(".audit-tabs [data-audit-view]").forEach((button) => {
      if (button.dataset.auditView === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    if (!ready) {
      list.replaceChildren();
      form.reset();
      form.hidden = true;
      selected = null;
      document.getElementById("audit-description").textContent = "";
      document.getElementById("audit-meta").textContent = "";
      document.getElementById("audit-history").textContent = "";
      document.getElementById("audit-categories").replaceChildren();
      document.getElementById("audit-attention").replaceChildren();
      document.getElementById("audit-activity").replaceChildren();
      return;
    }
    if (view === "overview") renderOverview();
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
    const version = ++loadVersion;
    data = null;
    notices = null;
    noticesError = "";
    render();
    status.textContent = "Loading security records...";
    const [auditResult, noticeResult] = await Promise.allSettled([
      request(endpoint), request("/api/admin/security-notices")
    ]);
    if (version !== loadVersion) return false;
    if (auditResult.status === "fulfilled" && Array.isArray(auditResult.value?.controls)
      && Array.isArray(auditResult.value.records) && Array.isArray(auditResult.value.recoveryItems)) {
      data = auditResult.value;
      if (noticeResult.status === "fulfilled" && Array.isArray(noticeResult.value?.notices)) notices = noticeResult.value.notices;
      else noticesError = noticeResult.status === "rejected" ? noticeResult.reason.message || "Please retry." : "Invalid response.";
      const category = filter.value;
      filter.replaceChildren(new Option("All categories", ""));
      for (const name of new Set(data.controls.map((item) => item.category))) filter.add(new Option(name, name));
      filter.value = category;
      render();
      status.textContent = noticesError ? "Security records loaded, but vulnerability notices are unavailable." : "Security records loaded.";
      return true;
    }
    status.textContent = auditResult.status === "rejected"
      ? auditResult.reason.message || "Could not load security records." : "Invalid security records response.";
    return false;
  }
  document.querySelectorAll("[data-audit-view]").forEach((button) => {
    button.addEventListener("click", () => { view = button.dataset.auditView; render(); });
  });
  filter.addEventListener("change", renderList);
  document.getElementById("audit-new").addEventListener("click", () => select("recovery", null));
  document.getElementById("audit-reload").addEventListener("click", () => { void load(); });
  document.getElementById("audit-copy-prompt").addEventListener("click", async () => {
    const text = document.getElementById("audit-prompt-text");
    const copyStatus = document.getElementById("audit-copy-status");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable.");
      await navigator.clipboard.writeText(text.value);
      copyStatus.textContent = "Request copied.";
    } catch (error) {
      document.getElementById("audit-prompt-details").open = true;
      text.focus();
      text.select();
      copyStatus.textContent = "Could not copy automatically. Copy the selected request manually.";
    }
  });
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
