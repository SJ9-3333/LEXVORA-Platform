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
  $("projectTitle").textContent = currentProject.title;
  $("projectDescription").textContent =
    currentProject.description || "No description added.";

  $("ownerName").textContent =
    currentUser.user_metadata?.full_name || currentUser.email;

  $("projectDate").textContent =
    new Date(currentProject.created_at).toLocaleDateString();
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

  editor.setSize("100%", 500);

  editor.on("change", () => {
    if ($("editorStatus")) {
      $("editorStatus").textContent = "● Unsaved changes";
    }
  });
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

/* ZIP */

function clearBlobUrls() {
  Object.values(blobUrls).forEach(url => URL.revokeObjectURL(url));
  blobUrls = {};
}

async function extractZip() {
  if (!currentProject.file_path) return;

  if (typeof JSZip === "undefined") {
    showMessage("JSZip library not loaded.");
    return;
  }

  $("fileList").textContent = "Extracting ZIP...";

  clearBlobUrls();

  const { data, error } = await db.storage
    .from("project-files")
    .createSignedUrl(currentProject.file_path, 120);

  if (error) {
    showMessage(error.message);
    return;
  }

  try {
    const response = await fetch(data.signedUrl);

    if (!response.ok) throw new Error("ZIP download failed.");

    projectZip = await JSZip.loadAsync(await response.blob());

    refreshFileManager();
    initializeEditor();

  } catch (error) {
    showMessage("ZIP extraction failed: " + error.message);
  }
}

/* FILE MANAGER */

function refreshFileManager() {
  if (!projectZip) return;

  zipFiles = {};

  for (const [path, file] of Object.entries(projectZip.files)) {
    if (!file.dir) zipFiles[path] = file;
  }

  displayFileManager();
  displayFileList();
}

function displayFileManager() {
  const list = $("fileManagerList");
  if (!list) return;

  list.innerHTML = "";

  const paths = Object.keys(projectZip.files).sort();

  if (!paths.length) {
    list.textContent = "No files or folders.";
    return;
  }

  paths.forEach(path => {
    const file = projectZip.files[path];

    const row = document.createElement("div");
    row.className = "file-row";

    if (selectedFile === path) row.classList.add("active");

    row.textContent = file.dir ? "📁 " + path : "📄 " + path;

    if (!file.dir) {
      row.addEventListener("click", () => openFile(path));
    }

    list.appendChild(row);
  });
}

function displayFileList() {
  const list = $("fileList");
  if (!list) return;

  list.innerHTML = "";

  const paths = Object.keys(zipFiles);

  const heading = document.createElement("h3");
  heading.textContent = "Project Files (" + paths.length + ")";
  list.appendChild(heading);

  paths.sort().forEach(path => {
    const row = document.createElement("div");
    row.className = "file-row";
    row.textContent = "📄 " + path;

    const button = document.createElement("button");
    button.className = "outline";
    button.textContent = "Open";
    button.onclick = () => openFile(path);

    row.appendChild(button);
    list.appendChild(row);
  });
}

function getNewPath(message, defaultValue = "") {
  const value = prompt(message, defaultValue);

  if (!value || !value.trim()) return null;

  const path = value.trim().replace(/^\/+|\/+$/g, "");

  if (
    path.includes("\\") ||
    path.split("/").some(part => !part || part === "..")
  ) {
    showMessage("Invalid file path.");
    return null;
  }

  return path;
}

/* NEW FILE */

async function newFile() {
  if (!projectZip) {
    showMessage("Upload a ZIP file first.");
    return;
  }

  const path = getNewPath(
    "Enter new file path (example: index.html)"
  );

  if (!path) return;

  if (projectZip.files[path] || projectZip.files[path + "/"]) {
    showMessage("File already exists.");
    return;
  }

  projectZip.file(path, "");

  selectedFile = path;

  refreshFileManager();
  initializeEditor();

  if (!editor) return;

  editor.setOption("mode", getEditorMode(path));
  editor.setValue("");
  $("editorFileName").textContent = path;

  $("fileManagerStatus").textContent = "New file created: " + path;

  scrollToEditor();
}

/* NEW FOLDER */

function newFolder() {
  if (!projectZip) {
    showMessage("Upload a ZIP file first.");
    return;
  }

  const path = getNewPath(
    "Enter folder path (example: images)"
  );

  if (!path) return;

  if (projectZip.files[path] || projectZip.files[path + "/"]) {
    showMessage("Folder already exists.");
    return;
  }

  projectZip.folder(path);

  refreshFileManager();

  $("fileManagerStatus").textContent = "Folder created: " + path;

  showMessage("Folder created. Click Save Changes.");
}

/* RENAME FILE */

async function renameFile() {
  if (!projectZip || !selectedFile) {
    showMessage("Select a file first.");
    return;
  }

  const oldPath = selectedFile;

  const newPath = getNewPath(
    "Enter new file path:",
    oldPath
  );

  if (!newPath || newPath === oldPath) return;

  if (projectZip.files[newPath] || projectZip.files[newPath + "/"]) {
    showMessage("This name already exists.");
    return;
  }

  try {
    const file = projectZip.file(oldPath);

    if (!file) throw new Error("File not found.");

    const content = await file.async("uint8array");

    projectZip.file(newPath, content, { binary: true });
    projectZip.remove(oldPath);

    selectedFile = newPath;

    refreshFileManager();

    initializeEditor();

    editor.setOption("mode", getEditorMode(newPath));
    editor.setValue(new TextDecoder().decode(content));

    $("editorFileName").textContent = newPath;
    $("fileManagerStatus").textContent = "Renamed: " + newPath;

    showMessage("File renamed. Click Save Changes.");

  } catch (error) {
    showMessage("Rename failed: " + error.message);
  }
}

/* DELETE FILE */

function deleteFile() {
  if (!projectZip || !selectedFile) {
    showMessage("Select a file first.");
    return;
  }

  const path = selectedFile;

  if (!confirm("Delete " + path + "?")) return;

  projectZip.remove(path);

  selectedFile = null;

  if (editor) editor.setValue("");

  $("editorFileName").textContent = "Select a file to edit";
  $("fileManagerStatus").textContent = "Deleted: " + path;

  refreshFileManager();

  showMessage("File deleted. Click Save Changes.");
}

/* OPEN FILE */

async function openFile(path) {
  if (!projectZip || !projectZip.files[path]) return;

  const extension = path.split(".").pop().toLowerCase();

  const editable = [
    "html", "htm", "css", "js", "json", "txt"
  ];

  selectedFile = path;

  if (!editable.includes(extension)) {
    refreshFileManager();
    $("fileManagerStatus").textContent =
      "Selected file: " + path + " (Not editable in text editor)";
    return;
  }

  initializeEditor();

  if (!editor) return;

  const content = await projectZip.file(path).async("text");

  editor.setOption("mode", getEditorMode(path));
  editor.setValue(content);
  editor.refresh();

  $("editorFileName").textContent = path;
  $("fileManagerStatus").textContent = "Selected: " + path;

  refreshFileManager();
  scrollToEditor();
}

/* AUTO SCROLL */

function scrollToEditor() {
  if (!editor) return;

  setTimeout(() => {
    editor.refresh();

    editor.getWrapperElement().scrollIntoView({
      behavior: "smooth",
      block: "center"
    });

    editor.focus();
  }, 150);
}

/* PREVIEW */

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

  $("previewFrame").srcdoc = doc.documentElement.outerHTML;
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
    showMessage("No project loaded.");
    return;
  }

  if (editor && selectedFile) {
    projectZip.file(selectedFile, editor.getValue());
  }

  const button = $("saveCodeBtn");
  button.disabled = true;
  button.textContent = "Saving...";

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
      await db.storage.from("project-files").remove([oldPath]);
    }

    selectedFile = null;

    await extractZip();

    editor.setValue("");
    $("editorFileName").textContent = "Select a file to edit";
    $("editorStatus").textContent = "● Saved successfully";

    showMessage("Project changes saved successfully!");

  } catch (error) {
    showMessage("Save failed: " + error.message);
  } finally {
    button.disabled = false;
    button.textContent = "💾 Save Changes";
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
    showMessage("Could not save ZIP: " + error.message);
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

/* PROJECT RENAME */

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

/* PROJECT DELETE */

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
  $("refreshPreviewBtn")?.addEventListener("click", previewProject);
  $("downloadZipBtn")?.addEventListener("click", downloadZip);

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
