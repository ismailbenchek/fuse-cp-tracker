// The shared page on GitHub Pages. There is no server: board.json holds the boards encrypted with a password,
// and this file decrypts it in the browser, then shows the two boards with boards.js.
(async () => {
  const KEY_ITERATIONS = 600_000; // matches week/publish.py
  const STORE = "week.share.password";
  const pageFetch = window.fetch.bind(window);
  const fromHex = (s) => Uint8Array.from(s.match(/../g), (b) => parseInt(b, 16));
  const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  let key = null, keySalt = null, boards = null;

  async function unlock(password) {
    const sealed = await (await pageFetch("board.json", { cache: "no-store" })).json();
    if (password !== null || sealed.salt !== keySalt) {
      const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password ?? localStorage.getItem(STORE)), "PBKDF2", false, ["deriveKey"]);
      key = await crypto.subtle.deriveKey(
        { name: "PBKDF2", hash: "SHA-256", salt: fromHex(sealed.salt), iterations: KEY_ITERATIONS },
        material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      keySalt = sealed.salt;
    }
    const zipped = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromHex(sealed.iv) }, key, fromBase64(sealed.data));
    boards = await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  }

  function ask(message) {
    return new Promise((resolve) => {
      document.querySelector("#shareLock")?.remove();
      const lock = document.createElement("form");
      lock.id = "shareLock";
      lock.style.cssText = "position:fixed;inset:0;z-index:99;display:grid;place-content:center;gap:12px;background:var(--bg,#f7f7f5);font:15px system-ui";
      lock.innerHTML = `<b>Trading board</b>
        <input type="password" placeholder="Password" autocomplete="current-password" required autofocus style="font:inherit;padding:9px 11px;width:260px;border-radius:8px;border:1px solid #d0d0cb">
        <button style="font:inherit;padding:9px 11px;border-radius:8px;border:0;background:#1c1c1a;color:#fff;cursor:pointer">Open</button>
        <small style="color:#c0392b">${message}</small>`;
      lock.onsubmit = (e) => { e.preventDefault(); resolve(lock.querySelector("input").value.trim()); };
      document.body.append(lock);
    });
  }

  // A link can carry the password after the #, which browsers never send to GitHub.
  let password = decodeURIComponent(location.hash.slice(1)) || localStorage.getItem(STORE);
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  for (let message = ""; ; message = "Wrong password, or the password has been changed.") {
    if (!password) password = await ask(message);
    try { await unlock(password); break; } catch { password = null; localStorage.removeItem(STORE); }
  }
  localStorage.setItem(STORE, password);
  document.querySelector("#shareLock")?.remove();

  // boards.js reads the boards over fetch; here those reads are answered from the decrypted copy.
  window.fetch = async (url, options) => {
    const board = new URL(url, location.href).pathname.match(/\/api\/(trading|outreach|pipeline|logos)$/)?.[1];
    if (!board) return pageFetch(url, options);
    await unlock(null).catch(() => location.reload());
    return new Response(JSON.stringify(boards[board]), { headers: { "Content-Type": "application/json" } });
  };

  const script = document.createElement("script");
  script.src = "static/boards.js";
  script.onload = () => {
    const show = (view) => {
      state.view = view;
      document.querySelectorAll("#viewSeg button").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
      $("#viewTrading").classList.toggle("hidden", view !== "trading");
      $("#viewOutreach").classList.toggle("hidden", view !== "outreach");
      $("#viewNda").classList.toggle("hidden", view !== "nda");
      ({ trading: loadTrading, outreach: loadOutreach, nda: loadNda })[view]();
    };
    $("#dateLabel").textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    $("#viewSeg").onclick = (e) => e.target.dataset.view && show(e.target.dataset.view);
    $("#oExport").onclick = () => {
      const file = new Blob([fromBase64(boards.workbook)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: `Outreach people ${new Date().toISOString().slice(0, 10)}.xlsx` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    const asked = new URLSearchParams(location.search).get("view");
    show(["outreach", "nda"].includes(asked) ? asked : "trading");
    setInterval(() => !document.hidden && show(state.view), 5 * 60_000);
  };
  document.body.append(script);
})();
