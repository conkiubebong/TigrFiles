"use strict";

const $ = (selector) => document.querySelector(selector);
const join = (parent, name) => parent ? parent + "/" + name : name;
const basename = (path) => path.split("/").filter(Boolean).at(-1);
const encoder = new TextEncoder();
const encode = (text) => Array.from(encoder.encode(text), (byte) => byte.toString(16).padStart(2, "0")).join("");
const sessionKey = location.hash.slice(1);
let strings = {};
let language = "en";
let nameOrder;
let dateFormat;

function tr(source) {
  return language === "en" ? strings[source] ?? source : source;
}

function refreshLanguage(code) {
  language = code === "vi" ? "vi" : "en";
  document.documentElement.lang = language;
  $("#language").value = language;
  nameOrder = new Intl.Collator(language, {numeric: true, sensitivity: "base"});
  dateFormat = new Intl.DateTimeFormat(language, {dateStyle: "medium"});
  for (const scope of [document, $("#empty-preview").content]) {
    for (const node of scope.querySelectorAll("[data-i18n]")) {
      node.textContent = tr(node.dataset.i18n);
    }
    for (const attr of ["aria-label", "title", "placeholder"]) {
      for (const node of scope.querySelectorAll(`[data-i18n-${attr}]`)) {
        node.setAttribute(attr, tr(node.getAttribute(`data-i18n-${attr}`)));
      }
    }
  }
  if (current) { draw(); preview(current.selected); }
}
const tabs = [];
let current = null;
let root = "";
let rootName = "";
let previewSequence = 0;
let imageUrl = "";

function element(tag, className, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

async function request(endpoint, path = "", member = "") {
  const response = await fetch("/api/" + endpoint, {
    headers: {
      "X-Browser-Key": sessionKey,
      "X-Browser-Path": encode(path),
      "X-Browser-Member": encode(member)
    }
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || tr("Không đọc được mục này."));
  }
  return response;
}

function formatSize(size) {
  if (size < 1024) return size + " B";
  if (size < 1024 ** 2) return (size / 1024).toFixed(1) + " KB";
  if (size < 1024 ** 3) return (size / 1024 ** 2).toFixed(1) + " MB";
  return (size / 1024 ** 3).toFixed(1) + " GB";
}

function newTab(path = "") {
  const tab = {
    history: [path], index: 0, filter: "", selected: null, cache: new Map(), scroll: 0
  };
  tabs.push(tab);
  activate(tab);
}

function activate(tab) {
  if (current && current !== tab) current.scroll = $("#rows").scrollTop;
  current = tab;
  draw();
  $("#rows").scrollTop = tab.scroll;
  loadRoot(tab);
  preview(tab.selected);
}

function closeTab(tab) {
  const index = tabs.indexOf(tab);
  tabs.splice(index, 1);
  if (tabs.length === 0) newTab();
  else if (current === tab) activate(tabs[Math.min(index, tabs.length - 1)]);
  else drawTabs();
}

function currentPath(tab = current) {
  return tab.history[tab.index];
}

function folderKey(path, member = "", zip = false) {
  return JSON.stringify([path, zip ? member : null]);
}

function locationState(tab) {
  const path = currentPath(tab);
  const key = folderKey(path);
  if (!tab.cache.has(key)) tab.cache.set(key, {listing: new Map(), expanded: new Set()});
  return tab.cache.get(key);
}

function directory(row) {
  return row.kind === "folder" || row.kind === "zip" || row.kind === "zip-folder";
}

function rootRow(tab) {
  return {path: currentPath(tab), member: "", kind: "folder"};
}

function expandableKey(row) {
  return folderKey(row.path, row.member, row.kind !== "folder");
}

function startListing(tab, place, row) {
  const key = expandableKey(row);
  if (place.listing.has(key)) return;
  const state = {loading: true, entries: [], truncated: false, error: ""};
  place.listing.set(key, state);
  request(row.kind === "folder" ? "list" : "zip", row.path, row.member)
    .then((response) => response.json())
    .then((result) => {
      state.entries = result.entries.sort((left, right) => {
        return Number(directory(right)) - Number(directory(left)) || nameOrder.compare(left.name, right.name);
      });
      state.truncated = result.truncated;
    })
    .catch((error) => { state.error = error.message; })
    .finally(() => {
      state.loading = false;
      if (tab === current && locationState(tab) === place) drawRows();
    });
}

function loadRoot(tab) {
  startListing(tab, locationState(tab), rootRow(tab));
}

function navigate(path, index = null) {
  if (index === null && path === currentPath()) return;
  if (index === null) {
    current.history.splice(current.index + 1);
    current.history.push(path);
    current.index++;
  } else current.index = index;
  current.selected = null;
  current.filter = "";
  current.scroll = 0;
  activate(current);
}

function drawTabs() {
  const list = $("#tabs");
  const prior = document.activeElement;
  const focus = prior?.closest(".tab")?.dataset.index;
  const focusClose = prior?.classList.contains("tab-close");
  list.replaceChildren();
  tabs.forEach((tab, index) => {
    const wrap = element("div", tab === current ? "tab active" : "tab");
    wrap.dataset.index = index;
    const name = basename(currentPath(tab)) || rootName;
    const button = element("button", "tab-name", name);
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(tab === current));
    button.setAttribute("aria-controls", "location-panel");
    button.title = currentPath(tab) || root;
    button.onclick = () => activate(tab);
    button.onkeydown = (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const step = event.key === "ArrowLeft" ? -1 : 1;
      const next = (index + step + tabs.length) % tabs.length;
      activate(tabs[next]);
      list.children[next].querySelector(".tab-name").focus();
    };
    const close = element("button", "tab-close", "×");
    close.setAttribute("aria-label", tr("Đóng tab ") + name);
    close.onclick = () => closeTab(tab);
    wrap.append(button, close);
    list.append(wrap);
  });
  if (focus !== undefined && list.children.length) {
    const target = list.children[Math.min(Number(focus), list.children.length - 1)];
    target.querySelector(focusClose ? ".tab-close" : ".tab-name").focus();
  }
}

function drawCrumbs(path) {
  const crumbs = $("#crumbs");
  crumbs.replaceChildren();
  const parts = path === "" ? [] : path.split("/");
  const labels = [rootName, ...parts];
  labels.forEach((part, index) => {
    if (index > 0) crumbs.append(element("span", "separator", "›"));
    const segment = element("button", "", part);
    if (index === labels.length - 1) segment.setAttribute("aria-current", "location");
    segment.onclick = () => navigate(parts.slice(0, index).join("/"));
    crumbs.append(segment);
  });
  crumbs.scrollLeft = crumbs.scrollWidth;
}

function draw() {
  const path = currentPath();
  drawTabs();
  drawCrumbs(path);
  $("#location").textContent = basename(path) || rootName;
  const separator = /^[a-z]:|^\\/i.test(root) ? "\\" : "/";
  const absolute = path ? root.replace(/[\\/]$/, "") + separator + path.split("/").join(separator) : root;
  $("#location-path").textContent = absolute;
  $("#location-path").title = absolute;
  $("#filter").value = current.filter;
  $("#back").disabled = current.index === 0;
  $("#forward").disabled = current.index === current.history.length - 1;
  $("#up").disabled = path === "";
  drawRows();
}

function identify(parent, item) {
  if (parent.kind === "folder") return {...item, path: join(parent.path, item.name), member: ""};
  return {...item, path: parent.path, member: join(parent.member, item.name)};
}

function rowKey(row) {
  return JSON.stringify([row.path, row.member, row.kind]);
}

function toggle(row) {
  const place = locationState(current);
  const key = expandableKey(row);
  if (place.expanded.has(key)) place.expanded.delete(key);
  else {
    if (place.listing.get(key)?.error) place.listing.delete(key);
    place.expanded.add(key);
    startListing(current, place, row);
  }
  drawRows();
}

function choose(row) {
  current.selected = row;
  $("#rows .selected")?.classList.remove("selected");
  [...$("#rows").children].find((node) => node.dataset.key === rowKey(row))?.classList.add("selected");
  preview(row);
}

function renderRow(row, depth, place) {
  const line = element("div", "file-row " + row.kind);
  line.dataset.key = rowKey(row);
  if (current.selected && rowKey(current.selected) === line.dataset.key) line.classList.add("selected");
  const cell = element("div", "name-cell");
  cell.style.paddingInlineStart = Math.min(depth, 10) * 16 + "px";
  if (directory(row)) {
    const expanded = place.expanded.has(expandableKey(row));
    const arrow = element("button", "twist", expanded ? "⌄" : "›");
    arrow.setAttribute("aria-expanded", String(expanded));
    arrow.setAttribute("aria-label", (expanded ? tr("Thu gọn ") : tr("Bung ")) + row.name);
    arrow.onclick = () => {
      toggle(row);
      [...$("#rows").children].find((node) => node.dataset.key === line.dataset.key)?.querySelector(".twist")?.focus();
    };
    cell.append(arrow);
  } else cell.append(element("span", "no-twist"));
  const name = element("button", "file-name");
  name.title = row.name;
  const glyph = element("span", "file-glyph", {folder:"▰", "zip-folder":"▰", zip:"▥", special:"↗"}[row.kind] || "▤");
  glyph.setAttribute("aria-hidden", "true");
  name.append(glyph, element("span", "", row.name));
  name.onclick = () => choose(row);
  name.ondblclick = () => {
    if (row.kind === "folder") navigate(row.path);
    else if (directory(row)) toggle(row);
  };
  name.onauxclick = (event) => {
    if (event.button === 1 && row.kind === "folder") {
      event.preventDefault();
      newTab(row.path);
    }
  };
  name.onkeydown = (event) => {
    if (event.key === "Enter" && row.kind === "folder") {
      event.preventDefault();
      if (event.ctrlKey) newTab(row.path);
      else navigate(row.path);
    }
    if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && directory(row)) {
      const isOpen = place.expanded.has(expandableKey(row));
      if (isOpen !== (event.key === "ArrowRight")) {
        event.preventDefault();
        toggle(row);
        [...$("#rows").children].find((node) => node.dataset.key === line.dataset.key)?.querySelector(".file-name")?.focus();
      }
    }
  };
  cell.append(name);
  const size = directory(row) && row.kind !== "zip" || row.kind === "special" ? "—" : formatSize(row.size);
  const date = row.modified > 0 && row.modified < 8.64e12 ? dateFormat.format(row.modified * 1000) : "—";
  line.append(cell, element("span", "", size), element("span", "", date));
  return line;
}

function drawRows() {
  const box = $("#rows");
  const place = locationState(current);
  const scroll = box.scrollTop;
  const fragment = document.createDocumentFragment();
  const filter = current.filter.toLowerCase();
  let count = 0;

  function note(text, depth) {
    const message = element("p", depth ? "nested-note" : "table-note", text);
    message.style.paddingInlineStart = (12 + Math.min(depth, 10) * 16) + "px";
    fragment.append(message);
  }

  function append(parent, depth) {
    const list = place.listing.get(expandableKey(parent));
    if (!list || list.loading) { note(tr("Đang đọc…"), depth); return; }
    if (list.error) { note(list.error, depth); return; }
    let matches = 0;
    for (const entry of list.entries) {
      if (filter && !entry.name.toLowerCase().includes(filter)) continue;
      const row = identify(parent, entry);
      fragment.append(renderRow(row, depth, place));
      count++;
      matches++;
      if (directory(row) && place.expanded.has(expandableKey(row))) append(row, depth + 1);
    }
    if (matches === 0) note(filter ? tr("Không có mục khớp bộ lọc.") : tr("Thư mục trống."), depth);
    if (list.truncated) note(tr("Chỉ hiển thị tối đa 5.000 mục."), depth);
  }

  append(rootRow(current), 0);
  box.replaceChildren(fragment);
  box.scrollTop = scroll;
  $("#status").textContent = count ? count + tr(" mục hiển thị") : "";
  $("#collapse").disabled = place.expanded.size === 0;
}

async function preview(row) {
  const id = ++previewSequence;
  const panel = $("#preview");
  if (imageUrl) { URL.revokeObjectURL(imageUrl); imageUrl = ""; }
  panel.replaceChildren();
  if (!row) {
    panel.append($("#empty-preview").content.cloneNode(true));
    return;
  }
  panel.append(element("h3", "preview-title", row.name));
  const location = row.member ? row.path + " / " + row.member : row.path;
  panel.append(element("p", "preview-description", location));
  if (directory(row)) {
    const message = row.kind === "zip" || row.kind === "zip-folder"
      ? tr("Bấm mũi tên cạnh tên để xem các mục bên trong ZIP.")
      : tr("Bấm mũi tên để bung tại chỗ, hoặc bấm đúp để mở thư mục.");
    panel.append(element("p", "preview-notice", message));
    return;
  }
  if (row.kind === "special") {
    panel.append(element("p", "preview-notice", tr("Đây là liên kết hoặc tệp đặc biệt.")));
    return;
  }
  const status = element("p", "preview-notice", tr("Đang đọc tệp…"));
  panel.append(status);
  try {
    const response = await request("preview", row.path, row.member);
    const data = await response.blob();
    if (id !== previewSequence) return;
    status.remove();
    if (data.type.startsWith("image/")) {
      const image = element("img", "");
      image.alt = row.name;
      imageUrl = URL.createObjectURL(data);
      image.src = imageUrl;
      image.onerror = () => image.replaceWith(element("p", "preview-notice", tr("Không thể hiển thị ảnh này.")));
      panel.append(image);
      return;
    }
    const text = await data.text();
    if (id !== previewSequence) return;
    if (/[\u0000-\u0008\u000e-\u001f]/.test(text) || text.includes("\uFFFD")) {
      panel.append(element("p", "preview-notice", tr("Tệp nhị phân hoặc văn bản không dùng UTF-8.")));
      return;
    }
    panel.append(element("pre", "preview-content", text || tr("(Tệp trống)")));
    if (row.size > data.size) panel.append(element("p", "preview-notice", tr("Đang hiển thị phần đầu của tệp.")));
  } catch (error) {
    if (id === previewSequence) status.textContent = error.message;
  }
}

$("#add").onclick = () => { if (current) newTab(currentPath()); };
$("#back").onclick = () => { if (current.index > 0) navigate("", current.index - 1); };
$("#forward").onclick = () => { if (current.index < current.history.length - 1) navigate("", current.index + 1); };
$("#up").onclick = () => navigate(currentPath().split("/").slice(0, -1).join("/"));
$("#refresh").onclick = () => {
  current.cache.delete(folderKey(currentPath()));
  current.selected = null;
  activate(current);
};
$("#collapse").onclick = () => { locationState(current).expanded.clear(); drawRows(); };
$("#filter").oninput = (event) => { current.filter = event.target.value; drawRows(); };
document.addEventListener("keydown", (event) => {
  if (!current || !event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.code === "KeyT") { event.preventDefault(); newTab(currentPath()); }
  if (event.code === "KeyW") { event.preventDefault(); closeTab(current); }
});

$("#language").onchange = async (event) => {
  const control = event.target;
  const requested = control.value;
  control.disabled = true;
  try {
    const response = await fetch("/api/language", {
      method: "POST",
      headers: {"X-Browser-Key": sessionKey, "X-Browser-Language": requested}
    });
    if (!response.ok) throw new Error("Could not save the interface language.");
    const saved = await response.json();
    refreshLanguage(saved.language);
  } catch (error) {
    control.value = language;
    $("#status").textContent = error.message;
  } finally {
    control.disabled = false;
  }
};

async function start() {
  try {
    const catalog = await fetch("/i18n-en.json");
    if (catalog.ok) strings = await catalog.json();
  } catch {}
  refreshLanguage("en");
  $("#language").disabled = true;
  for (const control of document.querySelectorAll(".toolbar button, .toolbar input, #add, #collapse")) control.disabled = true;
  preview(null);
  try {
    const config = await (await request("root")).json();
    root = config.root;
    refreshLanguage(config.language);
    $("#language").disabled = false;
    rootName = basename(root.replaceAll("\\", "/")) || root;
    for (const control of document.querySelectorAll(".toolbar button, .toolbar input, #add")) control.disabled = false;
    newTab();
  } catch (error) {
    $("#location").textContent = tr("Không mở được phiên");
    $("#rows").append(element("p", "table-note", tr("Mở đầy đủ địa chỉ mà chương trình in ra trong cửa sổ dòng lệnh.")));
    $("#status").textContent = error.message;
  }
}

start();
