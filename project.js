const db = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_KEY
);

let currentUser = null;
let currentProject = null;
let projectZip = null;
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

/* CODE EDITOR */

function initializeEditor() {
  if (editor) return;

  if (typeof CodeMirror === "undefined" || !$("codeEditor")) {
    showMessage("Code Editor library not loaded.");
    return;
  }

  editor = CodeMirror.fromTextArea($("codeEditor"), {
    lineNumbers: true,
    mode: "htmlmixed",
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

/* ZIP EXTRACTION */

async function extractZip() {
  if (!currentProject.file_path) return;

  if (typeof JSZip === "undefined") {
    showMessage("JSZip library not loaded.");
    return;
  }

  if ($("fileList"))
    $("fileList").textContent = "Extracting ZIP...";

  clearBlobUrls();

  const { data, error } = await db.storage
    .from("project-files")
    .createSignedUrl(currentProject.file_path, 120);

  if (error) {
    showMessage("Could not access ZIP: " + error.message);
    return;
  }

  try {
    const response = await fetch(data.signedUrl);

    if (!response.ok)
      throw new Error("Could not download ZIP.");

    const blob = await response.blob();

    projectZip = await JSZip.loadAsync(blob);
    zipFiles = {};

    for (const [path, file] of Object.entries(projectZip.files)) {
      if (!file.dir) zipFiles[path] = file;
    }

    displayFileList();
    displayFileManager();
    initializeEditor();

  } catch (error) {
    showMessage("ZIP extraction failed: " + error.message);
  }
}

/* FILE LIST */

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
      overflow-wrap:anywhere;
    `;

    const name = document.createElement("span");
    name.textContent = "📄 " + path;

    const button = document.createElement("button");
    button.textContent = "Open";

    button.addEventListener("click", () => openFile(path));

    row.append(name, button);
    fileList.appendChild(row);
  });

  const downloadButton = document.createElement("button");
  downloadButton.textContent = "Download ZIP";
  downloadButton.style.marginTop = "12px";
  downloadButton.addEventListener("click", downloadZip);

  fileList.appendChild(downloadButton);
}

/* FILE MANAGER */

function displayFileManager() {
  const list = $("fileManagerList");
  if (!list || !projectZip) return;

  list.innerHTML = "";

  const paths = Object.keys(projectZip.files).sort();

  if (!paths.length) {
    list.textContent = "No files or folders.";
    return;
  }

  paths.forEach(path => {
    const file = projectZip.files[path];

    const row = document.createElement("div");

    row.style.cssText = `
      padding:10px;
      margin:5px 0;
      border:1px solid #ddd;
      border-radius:7px;
      display:flex;
      gap:8px;
      align-items:center;
      overflow-wrap:anywhere;
      cursor:pointer;
    `;

    const name = document.createElement("span");

    name.textContent = file.dir
      ? "📁 " + path
      : "📄 " + path;

    row.appendChild(name);

    if (!file.dir) {
      row.addEventListener("click", () => openFile(path));
    }

    list.appendChild(row);
  });
}

function getNewPath(message, defaultValue = "") {
  const value = prompt(message, defaultValue);

  if (!value || !value.trim()) return null;

  const path = value.trim().replace(/^\/+|\/+$/g, "");

  if (
    path.includes("\\") ||
    path.split("/").some(part => part === "..")
  ) {
    showMessage("Invalid file path.");
    return null;
  }

  return path;
}

/* CREATE NEW FILE - AUTO OPEN EDITOR */

async function newFile() {
  if (!projectZip) {
    showMessage("Upload a ZIP file first.");
    return;
  }

  const path = getNewPath(
    "Enter new file path (example: css/style.css)"
  );

  if (!path) return;

  if (projectZip.files[path] || projectZip.files[path + "/"]) {
    showMessage("This file or folder already exists.");
    return;
  }

  try {
    // Create new file inside ZIP
    projectZip.file(path, "");

    // Update File Manager
    refreshFileManager();

    // Initialize Code Editor
    initializeEditor();

    if (!editor) return;

    // Select newly created file
    selectedFile = path;

    // Set editor mode
    editor.setOption("mode", getEditorMode(path));

    // Open empty file directly in editor
    editor.setValue("");
    editor.refresh();
    editor.focus();

    // Update editor filename
    if ($("editorFileName")) {
      $("editorFileName").textContent = path;
    }

    // Show status
    if ($("fileManagerStatus")) {
      $("fileManagerStatus").textContent =
        "New file created: " + path;
    }

    // Scroll directly to CodeMirror editor
    const editorElement = editor.getWrapperElement();

    editorElement.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

    editor.focus();

  } catch (error) {
    showMessage("Could not create file: " + error.message);
  }
}


/* CREATE NEW FOLDER */

function newFolder() {
  if (!projectZip) {
    showMessage("Upload a ZIP file first.");
    return;
  }

  const path = getNewPath(
    "Enter folder name (example: images)"
  );

  if (!path) return;

  if (projectZip.files[path + "/"] || projectZip.files[path]) {
    showMessage("Folder already exists.");
    return;
  }

  projectZip.folder(path);

  refreshFileManager();

  showMessage("Folder created. Remember to Save Changes.");
}

/* RENAME FILE */

async function renameFile() {
  if (!projectZip || !selectedFile) {
    showMessage("Open a file first.");
    return;
  }

  const oldPath = selectedFile;

  const newPath = getNewPath(
    "Enter new file path:",
    oldPath
  );

  if (!newPath || newPath === oldPath) return;

  if (projectZip.files[newPath] || projectZip.files[newPath + "/"]) {
    showMessage("A file or folder with this name already exists.");
    return;
  }

  const file = projectZip.file(oldPath);

  if (!file) return;

  const content = await file.async("uint8array");

  projectZip.file(newPath, content, {
    binary: true
  });

  projectZip.remove(oldPath);

  selectedFile = null;

  if (editor) editor.setValue("");

  if ($("editorFileName"))
    $("editorFileName").textContent = "Select a file to edit";

  refreshFileManager();

  showMessage("File renamed. Remember to Save Changes.");
}

/* DELETE FILE */

function deleteFile() {
  if (!projectZip || !selectedFile) {
    showMessage("Open a file first.");
    return;
  }

  if (!confirm("Delete " + selectedFile + "?")) return;

  projectZip.remove(selectedFile);

  selectedFile = null;

  if (editor) editor.setValue("");

  if ($("editorFileName"))
    $("editorFileName").textContent = "Select a file to edit";

  refreshFileManager();

  showMessage("File deleted. Remember to Save Changes.");
}

function refreshFileManager() {
  if (!projectZip) return;

  zipFiles = {};

  for (const [path, file] of Object.entries(projectZip.files)) {
    if (!file.dir) zipFiles[path] = file;
  }

  displayFileList();
  displayFileManager();
}

/* OPEN FILE */

async function openFile(path) {
  if (!projectZip || !projectZip.files[path]) return;

  const extension = path.split(".").pop().toLowerCase();

  const editable = [
    "html", "htm", "css", "js", "json", "txt"
  ];

  if (editable.includes(extension)) {
    initializeEditor();

    if (!editor) return;

    const content = await projectZip
      .file(path)
      .async("text");

    selectedFile = path;

    editor.setOption("mode", getEditorMode(path));
    editor.setValue(content);
    editor.refresh();

    if ($("editorFileName"))
      $("editorFileName").textContent = path;

    return;
  }

  const url = await getBlobUrl(path);

  if (url) window.open(url, "_blank");
}

/* FILE PREVIEW */

function getMimeType(path) {
  const ext = path.split(".").pop().toLowerCase();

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

  return types[ext] || "application/octet-stream";
}

async function getBlobUrl(path) {
  if (blobUrls[path]) return blobUrls[path];

  const file = projectZip?.file(path);
  if (!file) return null;

  const content = await file.async("uint8array");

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
  const file = projectZip?.file(path);
  if (!file) return;

  const html = await file.async("text");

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

  const frame = $("previewFrame");

  if (!frame) {
    showMessage("Preview frame not found.");
    return;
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

/* SAVE CHANGES */

async function saveCode() {
  if (!projectZip || !currentProject) {
    showMessage("No project is loaded.");
    return;
  }

  if (editor && selectedFile) {
    projectZip.file(selectedFile, editor.getValue());
  }

  const button = $("saveCodeBtn");

  if (button) {
    button.disabled = true;
    button.textContent = "Saving...";
  }

  try {
    const newBlob = await projectZip.generateAsync({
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
      const { error: removeError } = await db.storage
        .from("project-files")
        .remove([oldPath]);

      if (removeError) {
        console.error("Old ZIP cleanup failed:", removeError);
      }
    }

    selectedFile = null;

    await extractZip();

    if (editor) editor.setValue("");

    if ($("editorFileName"))
      $("editorFileName").textContent = "Select a file to edit";

    showMessage("Project changes saved successfully!");

  } catch (error) {
    showMessage("Save failed: " + error.message);
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = "Save Changes";
    }
  }
}

/* ZIP UPLOAD */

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

  if (oldPath) {
    await db.storage.from("project-files").remove([oldPath]);
  }

  input.value = "";
  selectedFile = null;

  await extractZip();

  showMessage("ZIP uploaded successfully!");
}

/* DOWNLOAD ZIP */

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

/* RENAME PROJECT */

async function renameProject() {
  const newName = prompt(
    "Enter new project name:",
    currentProject.title
  );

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

/* DELETE PROJECT */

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

/* INITIALIZE */

async function initializeProject() {
  $("saveCodeBtn")?.addEventListener("click", saveCode);

  $("newFileBtn")?.addEventListener("click", newFile);
  $("newFolderBtn")?.addEventListener("click", newFolder);
  $("renameFileBtn")?.addEventListener("click", renameFile);
  $("deleteFileBtn")?.addEventListener("click", deleteFile);

  $("uploadBtn")?.addEventListener("click", () => {
    $("zipInput")?.click();
  });

  $("zipInput")?.addEventListener("change", uploadZip);
  $("renameBtn")?.addEventListener("click", renameProject);
  $("deleteBtn")?.addEventListener("click", deleteProject);
  $("previewBtn")?.addEventListener("click", previewProject);

  const loggedIn = await checkLogin();

  if (!loggedIn) return;

  await loadProject();
}

window.addEventListener("beforeunload", clearBlobUrls);

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeProject);
} else {
  initializeProject();
}
