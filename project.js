const db = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_KEY
);

let currentUser = null;
let currentProject = null;
let zipFiles = {};
let blobUrls = {};
let editor = null;
let selectedFile = null;

const projectId = new URLSearchParams(location.search).get("id");
const $ = id => document.getElementById(id);

function showMessage(message) {
  alert(message);
}

async function checkLogin() {
  const { data, error } = await db.auth.getUser();

  if (error || !data.user) {
    location.href = "auth.html";
    return false;
  }

  currentUser = data.user;
  return true;
}

async function loadProject() {
  if (!projectId) {
    showMessage("Project ID is missing.");
    location.href = "index.html";
    return;
  }

  const { data, error } = await db
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .eq("user_id", currentUser.id)
    .single();

  if (error || !data) {
    showMessage("Project not found.");
    location.href = "index.html";
    return;
  }

  currentProject = data;
  displayProject();

  if (currentProject.file_path) {
    await extractZip();
  }
}

function displayProject() {
  if ($("projectTitle"))
    $("projectTitle").textContent = currentProject.title;

  if ($("projectDescription"))
    $("projectDescription").textContent =
      currentProject.description || "No description added.";

  if ($("ownerName"))
    $("ownerName").textContent =
      currentUser.user_metadata?.full_name || currentUser.email;

  if ($("projectDate"))
    $("projectDate").textContent =
      new Date(currentProject.created_at).toLocaleDateString();
}

function clearBlobUrls() {
  Object.values(blobUrls).forEach(url => URL.revokeObjectURL(url));
  blobUrls = {};
}

function initializeEditor() {
  if (typeof CodeMirror === "undefined" || !$("codeEditor")) {
    showMessage("Code Editor library not loaded. Refresh the page.");
    return;
  }

  if (editor) return;

  editor = CodeMirror.fromTextArea($("codeEditor"), {
    lineNumbers: true,
    mode: "htmlmixed",
    theme: "default",
    lineWrapping: true,
    tabSize: 2,
    indentUnit: 2
  });

  editor.setSize("100%", 400);
}

function getEditorMode(path) {
  const ext = path.split(".").pop().toLowerCase();

  const modes = {
    html: "htmlmixed",
    htm: "htmlmixed",
    css: "css",
    js: "javascript",
    json: "javascript",
    txt: "text/plain"
  };

  return modes[ext] || "text/plain";
}

async function extractZip() {
  if (!currentProject.file_path) return;

  if (typeof JSZip === "undefined") {
    showMessage("JSZip library not loaded.");
    return;
  }

  const fileList = $("fileList");

  if (fileList) fileList.textContent = "Extracting ZIP...";

  clearBlobUrls();
  zipFiles = {};

  const { data, error } = await db.storage
    .from("project-files")
    .createSignedUrl(currentProject.file_path, 120);

  if (error) {
    showMessage("Could not access ZIP: " + error.message);
    return;
  }

  try {
    const response = await fetch(data.signedUrl);

    if (!response.ok) throw new Error("Could not download ZIP.");

    const zipBlob = await response.blob();
    const zip = await JSZip.loadAsync(zipBlob);

    for (const [path, file] of Object.entries(zip.files)) {
      if (!file.dir) zipFiles[path] = file;
    }

    displayFileList();
    initializeEditor();

  } catch (error) {
    if (fileList) fileList.textContent = "ZIP extraction failed.";
    showMessage(error.message);
  }
}

function displayFileList() {
  const fileList = $("fileList");
  if (!fileList) return;

  fileList.innerHTML = "";

  const paths = Object.keys(zipFiles);

  if (!paths.length) {
    fileList.textContent = "No files found inside ZIP.";
    return;
  }

  const heading = document.createElement("h3");
  heading.textContent = "Project Files (" + paths.length + ")";
  fileList.appendChild(heading);

  paths.sort().forEach(path => {
    const row = document.createElement("div");

    row.style.cssText = `
      padding:10px;
      margin:6px 0;
      border:1px solid #ddd;
      border-radius:7px;
      display:flex;
      justify-content:space-between;
      align-items:center;
      gap:10px;
      cursor:pointer;
      overflow-wrap:anywhere;
    `;

    const name = document.createElement("span");
    name.textContent = "📄 " + path;

    const button = document.createElement("button");
    button.textContent = "Open";
    button.style.cssText = "padding:7px 14px;cursor:pointer;";

    button.addEventListener("click", event => {
      event.stopPropagation();
      openFile(path);
    });

    row.addEventListener("click", () => openFile(path));

    row.append(name, button);
    fileList.appendChild(row);
  });

  const downloadButton = document.createElement("button");
  downloadButton.textContent = "Download ZIP";
  downloadButton.style.cssText = "margin-top:12px;padding:10px 18px;";
  downloadButton.addEventListener("click", downloadZip);

  fileList.appendChild(downloadButton);
}

async function openFile(path) {
  const extension = path.split(".").pop().toLowerCase();
  const editable = ["html", "htm", "css", "js", "json", "txt"];

  if (editable.includes(extension)) {
    initializeEditor();

    if (!editor) return;

    try {
      const content = await zipFiles[path].async("text");

      selectedFile = path;

      editor.setOption("mode", getEditorMode(path));
      editor.setValue(content);

      if ($("editorFileName"))
        $("editorFileName").textContent = path;

      $("saveCodeBtn")?.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });

    } catch (error) {
      showMessage("Could not load file: " + error.message);
    }

    return;
  }

  const url = await getBlobUrl(path);

  if (!url) {
    showMessage("File could not be opened.");
    return;
  }

  window.open(url, "_blank");
}

function getMimeType(path) {
  const extension = path.split(".").pop().toLowerCase();

  const types = {
    html: "text/html",
    htm: "text/html",
    css: "text/css",
    js: "text/javascript",
    json: "application/json",
    txt: "text/plain",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    svg: "image/svg+xml",
    webp: "image/webp",
    ico: "image/x-icon",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    pdf: "application/pdf"
  };

  return types[extension] || "application/octet-stream";
}

async function getBlobUrl(path) {
  if (blobUrls[path]) return blobUrls[path];

  const file = zipFiles[path];
  if (!file) return null;

  const content = await file.async("blob");

  const blob = new Blob([content], {
    type: getMimeType(path)
  });

  blobUrls[path] = URL.createObjectURL(blob);

  return blobUrls[path];
}

function resolvePath(base, relative) {
  try {
    relative = decodeURIComponent(relative);
  } catch (e) {}

  const parts = base.split("/");
  parts.pop();

  relative.split("/").forEach(part => {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  });

  return parts.join("/");
}

async function previewHTML(path) {
  const file = zipFiles[path];
  if (!file) return;

  let html = await file.async("text");

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");

  const elements = doc.querySelectorAll("[src], [href]");

  for (const element of elements) {
    for (const attribute of ["src", "href"]) {
      const value = element.getAttribute(attribute);

      if (
        !value ||
        value.startsWith("#") ||
        /^(https?:|data:|blob:|mailto:|tel:|javascript:|\/\/)/i.test(value)
      ) continue;

      const cleanPath = value.split("?")[0].split("#")[0];
      const target = resolvePath(path, cleanPath);

      const url = await getBlobUrl(target);

      if (url) element.setAttribute(attribute, url);
    }
  }

  let frame = $("previewFrame");

  if (!frame) {
    const container = document.createElement("div");
    container.style.cssText = "margin-top:20px;";

    const title = document.createElement("h3");
    title.textContent = "Live Preview";

    frame = document.createElement("iframe");
    frame.id = "previewFrame";

    container.append(title, frame);

    if ($("fileList")) $("fileList").after(container);
    else document.body.appendChild(container);
  }

  frame.style.cssText = `
    width:100%;
    height:600px;
    border:1px solid #ccc;
    border-radius:10px;
    background:white;
  `;

  frame.setAttribute("sandbox", "allow-scripts");
  frame.srcdoc = doc.documentElement.outerHTML;
}

async function saveCode() {
  if (!editor || !selectedFile) {
    showMessage("Please open a code file first.");
    return;
  }

  const button = $("saveCodeBtn");
  if (button) {
    button.disabled = true;
    button.textContent = "Saving...";
  }

  try {
    const oldFile = zipFiles[selectedFile];
    const originalZip = await JSZip.loadAsync(
      await oldFile.internalStream("uint8array").accumulate()
    ).catch(() => null);

    const content = editor.getValue();

    const zip = new JSZip();

    for (const [path, file] of Object.entries(zipFiles)) {
      if (path === selectedFile) {
        zip.file(path, content);
      } else {
        zip.file(path, await file.async("uint8array"));
      }
    }

    const newBlob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE"
    });

    const newPath =
      `${currentUser.id}/${projectId}/${Date.now()}-updated.zip`;

    const { error: uploadError } = await db.storage
      .from("project-files")
      .upload(newPath, newBlob, {
        contentType: "application/zip"
      });

    if (uploadError) throw uploadError;

    const oldPath = currentProject.file_path;

    const { data, error } = await db
      .from("projects")
      .update({
        file_path: newPath,
        file_name: "updated.zip",
        file_size: newBlob.size
      })
      .eq("id", projectId)
      .eq("user_id", currentUser.id)
      .select()
      .single();

    if (error) {
      await db.storage.from("project-files").remove([newPath]);
      throw error;
    }

    currentProject = data;

    if (oldPath) {
      await db.storage.from("project-files").remove([oldPath]);
    }

    clearBlobUrls();
    await extractZip();

    selectedFile = null;

    if ($("editorFileName"))
      $("editorFileName").textContent = "Select a file to edit";

    if (editor) editor.setValue("");

    showMessage("Changes saved successfully!");

  } catch (error) {
    showMessage("Save failed: " + error.message);
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = "Save Changes";
    }
  }
}

async function uploadZip() {
  const input = $("zipInput");

  if (!input || !input.files.length) return;

  const file = input.files[0];

  if (!file.name.toLowerCase().endsWith(".zip")) {
    showMessage("Please select a ZIP file.");
    input.value = "";
    return;
  }

  const uploadPath =
    `${currentUser.id}/${projectId}/${Date.now()}-${file.name}`;

  showMessage("Uploading ZIP. Please wait.");

  const { error: uploadError } = await db.storage
    .from("project-files")
    .upload(uploadPath, file);

  if (uploadError) {
    showMessage("Upload failed: " + uploadError.message);
    input.value = "";
    return;
  }

  const oldPath = currentProject.file_path;

  const { data, error } = await db
    .from("projects")
    .update({
      file_name: file.name,
      file_path: uploadPath,
      file_size: file.size
    })
    .eq("id", projectId)
    .eq("user_id", currentUser.id)
    .select()
    .single();

  if (error) {
    await db.storage.from("project-files").remove([uploadPath]);
    showMessage("Could not save ZIP details: " + error.message);
    input.value = "";
    return;
  }

  currentProject = data;

  if (oldPath) await db.storage.from("project-files").remove([oldPath]);

  clearBlobUrls();
  zipFiles = {};
  selectedFile = null;

  input.value = "";

  await extractZip();

  showMessage("ZIP uploaded and extracted successfully!");
}

async function downloadZip() {
  if (!currentProject.file_path) return;

  const { data, error } = await db.storage
    .from("project-files")
    .createSignedUrl(currentProject.file_path, 60);

  if (error) {
    showMessage("Download failed: " + error.message);
    return;
  }

  const link = document.createElement("a");
  link.href = data.signedUrl;
  link.download = currentProject.file_name || "project.zip";
  link.click();
}

async function renameProject() {
  const newName = prompt("Enter new project name:", currentProject.title);

  if (!newName || !newName.trim()) return;

  const { data, error } = await db
    .from("projects")
    .update({ title: newName.trim() })
    .eq("id", projectId)
    .eq("user_id", currentUser.id)
    .select()
    .single();

  if (error) {
    showMessage("Rename failed: " + error.message);
    return;
  }

  currentProject = data;
  displayProject();

  showMessage("Project renamed successfully!");
}

async function deleteProject() {
  if (!confirm("Are you sure you want to delete this project?")) return;

  if (currentProject.file_path) {
    const { error } = await db.storage
      .from("project-files")
      .remove([currentProject.file_path]);

    if (error) {
      showMessage("Could not delete ZIP: " + error.message);
      return;
    }
  }

  const { error } = await db
    .from("projects")
    .delete()
    .eq("id", projectId)
    .eq("user_id", currentUser.id);

  if (error) {
    showMessage("Delete failed: " + error.message);
    return;
  }

  clearBlobUrls();

  showMessage("Project deleted successfully!");
  location.href = "index.html";
}

function previewProject() {
  const htmlFile = Object.keys(zipFiles).find(path =>
    /(^|\/)index\.html?$/i.test(path)
  );

  if (!htmlFile) {
    showMessage("No index.html file found inside ZIP.");
    return;
  }

  previewHTML(htmlFile);
}

async function initializeProject() {
  const loggedIn = await checkLogin();
  if (!loggedIn) return;

  await loadProject();

  $("saveCodeBtn")?.addEventListener("click", saveCode);

  $("uploadBtn")?.addEventListener("click", () => {
    $("zipInput")?.click();
  });

  $("zipInput")?.addEventListener("change", uploadZip);
  $("renameBtn")?.addEventListener("click", renameProject);
  $("deleteBtn")?.addEventListener("click", deleteProject);
  $("previewBtn")?.addEventListener("click", previewProject);
}

window.addEventListener("beforeunload", clearBlobUrls);

initializeProject();
