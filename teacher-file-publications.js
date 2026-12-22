(() => {
  "use strict";
  const endpoint = "/api/teacher-files/publications";
  const form = document.getElementById("file-publication-form");
  const list = document.getElementById("file-publication-list");
  const status = document.getElementById("file-publication-status");

  async function request(options) {
    const response = await fetch(endpoint, { cache: "no-store", ...options });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`);
    return body;
  }
  async function load() {
    try {
      const { files } = await request();
      list.replaceChildren();
      for (const file of files) {
        const item = document.createElement("li");
        const text = document.createElement("span");
        text.textContent = file.file_path + " ";
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Remove student access";
        button.addEventListener("click", async () => {
          button.disabled = true;
          try {
            await update(file.file_path, false);
            await load();
          } catch (error) {
            status.textContent = error.message;
            button.disabled = false;
          }
        });
        item.append(text, button);
        list.append(item);
      }
      status.textContent = `${files.length} file(s) published for students.`;
    } catch (error) {
      list.replaceChildren();
      status.textContent = error.message;
    }
  }
  function update(path, published) {
    return request({
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, published })
    });
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      await update(form.elements.path.value.trim(), true);
      form.reset();
      await load();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  window.addEventListener("hub-auth-state-changed", () => { void load(); });
  void load();
})();
