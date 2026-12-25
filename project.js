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
let previewPath = "index.html";
let isInitialized = false;

const projectId = new URLSearchParams(location.search).get("id");

const $ = id => document.getElementById(id);

function getElement(...ids) {
  for (const id of ids) {
    const element = $(id);
    if (element) return element;
  }
  return null;
}

function showMessage(message) {
  const box = getElement(
    "statusMessage",
    "message",
    "projectMessage",
    "alertMessage"
  );

  if (box) {
    box.textContent = message;
    box.style.display = "block";

    clearTimeout(box._timer);

    box._timer = setTimeout(() => {
      box.style.display = "none";
    }, 4000);
  } else {
    alert(message);
  }
}

function getPreviewFrame() {
  return getElement("previewFrame", "livePreview", "preview");
}

function getEditorElement() {
  return getElement("codeEditor", "editor", "editorArea");
}

function normalizePath(path) {
  return String(path || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
}

function isTextFile(path) {
  return /\.(html?|css|js|json|txt|md|xml|svg|php|py|java|c|cpp|ts|jsx|tsx|yml|yaml|sql)$/i.test(path);
}

function clearBlobUrls() {
  Object.values(blobUrls).forEach(url => {
    try {
      URL.revokeObjectURL(url);
    } catch (e) {}
  });

  blobUrls = {};
}

function syncEditor() {
  if (!editor || !selectedFile) return;

  if (!zipFiles[selectedFile]) {
    zipFiles[selectedFile] = {
      dir: false,
      content: ""
    };
  }

  zipFiles[selectedFile].content = editor.getValue();
}

function getEditorValue() {
  if (editor) return editor.getValue();

  const textarea = getEditorElement();

  return textarea ? textarea.value : "";
}

function setEditorValue(value) {
  if (editor) {
    editor.setValue(value || "");
    editor.refresh();
    return;
  }

  const textarea = getEditorElement();

  if (textarea) textarea.value = value || "";
}

function initializeEditor() {
  const textarea = getEditorElement();

  if (!textarea) return;

  if (window.CodeMirror && !editor) {
    editor = CodeMirror.fromTextArea(textarea, {
      lineNumbers: true,
      mode: "htmlmixed",
      theme: "default",
      lineWrapping: true,
      tabSize: 2,
      indentUnit: 2,
      autoCloseTags: true,
      autoCloseBrackets: true
    });
  }
}

function setEditorMode(path) {
  if (!editor || !window.CodeMirror) return;

  let mode = "text";

  if (/\.html?$/i.test(path)) mode = "htmlmixed";
  else if (/\.css$/i.test(path)) mode = "css";
  else if (/\.js$/i.test(path)) mode = "javascript";
  else if (/\.json$/i.test(path)) mode = "application/json";
  else if (/\.xml$/i.test(path)) mode = "xml";
  else if (/\.md$/i.test(path)) mode = "markdown";

  editor.setOption("mode", mode);
}

function getNewPath(message, defaultValue = "") {
  const value = prompt(message, defaultValue);

  if (!value || !value.trim()) return null;

  const path = normalizePath(value.trim());

  if (
    path.includes("\\") ||
    path.split("/").some(part =>
      !part || part === ".." || part === "."
    )
  ) {
    showMessage("Invalid file path.");
    return null;
  }

  return path;
}

function findIndexFile() {
  if (zipFiles["index.html"]) return "index.html";

  const paths = Object.keys(zipFiles);

  return paths.find(path =>
    /(^|\/)index\.html?$/i.test(path)
  ) || null;
}

function getFileContent(path) {
  const file = zipFiles[path];

  if (!file || file.dir) return "";

  return file.content || "";
}

function setFileContent(path, content) {
  zipFiles[path] = {
    dir: false,
    content: content
  };
}

function createStarterWorkspace() {
  zipFiles = {};

  const starterHTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>My Website</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>

  <h1>Welcome to My Website</h1>
  <p>Your website is ready to build with LEXVORA Platform.</p>

  <script src="script.js"><\/script>
</body>
</html>`;

  const starterCSS = `body {
  margin: 0;
  padding: 40px;
  font-family: Arial, sans-serif;
  background: #f5f7ff;
  color: #17213b;
}

h1 {
  color: #7138ff;
}`;

  const starterJS = `console.log("Welcome to LEXVORA Platform!");`;

  setFileContent("index.html", starterHTML);
  setFileContent("style.css", starterCSS);
  setFileContent("script.js", starterJS);
}

async function initializeProject() {
  if (isInitialized) return;

  isInitialized = true;

  try {
    if (!projectId) {
      showMessage("Project ID missing.");
      return;
    }

    initializeEditor();

    const { data, error } = await db.auth.getSession();

    if (error) throw error;

    currentUser = data.session?.user;

    if (!currentUser) {
      location.href = "auth.html";
      return;
    }

    await loadProject();

    bindEvents();

    renderFileList();

    const indexPath = findIndexFile();

    if (indexPath) {
      await openFile(indexPath);
      await previewProject();
    } else {
      setEditorValue("");
      clearPreview();
    }

    updateProjectInformation();

  } catch (error) {
    console.error(error);
    showMessage(error.message || "Project loading failed.");
  }
}

async function loadProject() {
  const { data, error } = await db
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .eq("user_id", currentUser.id)
    .single();

  if (error) throw error;

  currentProject = data;

  if (currentProject.file_path) {
    await extractZip();
  } else {
    createStarterWorkspace();
  }
}

function updateProjectInformation() {
  if (!currentProject) return;

  const title = getElement("projectTitle", "projectName", "title");

  if (title) title.textContent = currentProject.title || "Untitled Project";

  const description = getElement(
    "projectDescription",
    "projectDesc",
    "description"
  );

  if (description) {
    description.textContent =
      currentProject.description || "No description";
  }

  const owner = getElement("projectOwner", "ownerName");

  if (owner) {
    owner.textContent =
      currentUser.user_metadata?.full_name ||
      currentUser.email ||
      "User";
  }

  const date = getElement("projectDate", "createdDate");

  if (date) {
    date.textContent = currentProject.created_at
      ? new Date(currentProject.created_at).toLocaleDateString()
      : "";
  }
}

async function extractZip() {
  if (!currentProject?.file_path) {
    createStarterWorkspace();
    return;
  }

  if (!window.JSZip) {
    throw new Error("JSZip library is missing in project.html.");
  }

  showMessage("Loading project files...");

  const { data, error } = await db.storage
    .from("project-files")
    .download(currentProject.file_path);

  if (error) throw error;

  projectZip = await JSZip.loadAsync(data);

  zipFiles = {};

  const entries = Object.entries(projectZip.files);

  for (const [path, file] of entries) {
    if (file.dir) {
      zipFiles[path] = {
        dir: true,
        content: ""
      };

      continue;
    }

    if (isTextFile(path)) {
      const content = await file.async("text");

      zipFiles[path] = {
        dir: false,
        content: content
      };
    } else {
      const content = await file.async("uint8array");

      zipFiles[path] = {
        dir: false,
        content: content
      };
    }
  }

  showMessage("Project files loaded.");
}

function renderFileList() {
  const list = getElement(
  "fileList",
  "fileManagerList",
  "filesList",
  "fileManager",
  "fileTree"
);

  if (!list) return;

  list.innerHTML = "";

  const paths = Object.keys(zipFiles).sort((a, b) => {
    const aDir = zipFiles[a].dir;
    const bDir = zipFiles[b].dir;

    if (aDir && !bDir) return -1;
    if (!aDir && bDir) return 1;

    return a.localeCompare(b);
  });

  if (!paths.length) {
    list.innerHTML = "<p>No files found.</p>";
    return;
  }

  paths.forEach(path => {
    const file = zipFiles[path];

    const row = document.createElement("div");

    row.className = "file-item";

    if (selectedFile === path) {
      row.classList.add("active");
    }

    const name = path.split("/").pop();

    row.textContent = (file.dir ? "📁 " : "📄 ") + name;

    row.title = path;

    row.style.cursor = "pointer";

    row.addEventListener("click", () => {
      if (!file.dir) openFile(path);
    });

    list.appendChild(row);
  });
}

async function openFile(path) {
  path = normalizePath(path);

  if (!zipFiles[path] || zipFiles[path].dir) {
    showMessage("File not found.");
    return;
  }

  if (!isTextFile(path)) {
    selectedFile = path;
    renderFileList();

    showMessage("This file is binary and cannot be edited in the text editor.");

    return;
  }

  syncEditor();

  selectedFile = path;

  const content = getFileContent(path);

  setEditorValue(content);

  setEditorMode(path);

  const filename = getElement(
    "editorFilename",
    "currentFilename",
    "fileName"
  );

  if (filename) filename.textContent = path;

  const status = getElement("fileStatus", "editorStatus");

  if (status) status.textContent = "Editing";

  renderFileList();
}

function newFile() {
  syncEditor();

  const path = getNewPath(
    "Enter new file path:",
    "pages/about.html"
  );

  if (!path) return;

  if (zipFiles[path]) {
    showMessage("File already exists.");
    return;
  }

  setFileContent(path, "");

  renderFileList();

  openFile(path);

  showMessage("New file created.");
}

function newFolder() {
  syncEditor();

  const path = getNewPath(
    "Enter folder path:",
    "assets"
  );

  if (!path) return;

  const folderPath = path + "/";

  if (zipFiles[folderPath]) {
    showMessage("Folder already exists.");
    return;
  }

  zipFiles[folderPath] = {
    dir: true,
    content: ""
  };

  renderFileList();

  showMessage("New folder created.");
}

async function renameFile() {
  if (!selectedFile) {
    showMessage("Select a file first.");
    return;
  }

  const oldPath = selectedFile;

  const newPath = getNewPath(
    "Enter new file path:",
    oldPath
  );

  if (!newPath || newPath === oldPath) return;

  if (zipFiles[newPath]) {
    showMessage("This file already exists.");
    return;
  }

  syncEditor();

  const file = zipFiles[oldPath];

  if (!file) return;

  zipFiles[newPath] = file;

  delete zipFiles[oldPath];

  selectedFile = newPath;

  clearBlobUrls();

  renderFileList();

  if (isTextFile(newPath)) {
    await openFile(newPath);
  } else {
    setEditorValue("");
  }

  await previewProject();

  showMessage("File renamed successfully.");
}

async function deleteFile() {
  if (!selectedFile) {
    showMessage("Select a file first.");
    return;
  }

  const path = selectedFile;

  if (!confirm("Delete " + path + "?")) return;

  syncEditor();

  const isFolder = zipFiles[path]?.dir;

  if (isFolder) {
    Object.keys(zipFiles).forEach(item => {
      if (item === path || item.startsWith(path + "/")) {
        delete zipFiles[item];
      }
    });
  } else {
    delete zipFiles[path];
  }

  selectedFile = null;

  setEditorValue("");

  clearBlobUrls();

  renderFileList();

  await previewProject();

  showMessage("Deleted successfully.");
}

async function saveCode() {
  if (!currentProject || !currentUser) return;

  const button = getElement("saveBtn", "saveChangesBtn");

  try {
    if (button) button.disabled = true;

    syncEditor();

    if (!window.JSZip) {
      throw new Error("JSZip library is missing.");
    }

    const zip = new JSZip();

    Object.entries(zipFiles).forEach(([path, file]) => {
      if (file.dir) {
        zip.folder(path);
      } else {
        zip.file(path, file.content);
      }
    });

    const blob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: {
        level: 6
      }
    });

    const uploadPath =
      `${currentUser.id}/${projectId}/${Date.now()}-${currentProject.file_name || "project.zip"}`;

    const { error: uploadError } = await db.storage
      .from("project-files")
      .upload(uploadPath, blob, {
        contentType: "application/zip",
        upsert: false
      });

    if (uploadError) throw uploadError;

    const { data, error } = await db
      .from("projects")
      .update({
        file_path: uploadPath,
        file_name: "project.zip",
        file_size: blob.size,
        updated_at: new Date().toISOString()
      })
      .eq("id", projectId)
      .eq("user_id", currentUser.id)
      .select()
      .single();

    if (error) {
      await db.storage
        .from("project-files")
        .remove([uploadPath]);

      throw error;
    }

    currentProject = data;

    projectZip = zip;

    renderFileList();

    showMessage("Changes saved successfully.");

  } catch (error) {
    console.error(error);
    showMessage(error.message || "Save failed.");
  } finally {
    if (button) button.disabled = false;
  }
}

async function uploadZip() {
  const input = getElement("zipInput", "uploadZipInput");

  if (!input) {
    showMessage("ZIP input not found.");
    return;
  }

  const file = input.files?.[0];

  if (!file) {
    showMessage("Select a ZIP file first.");
    return;
  }

  if (!file.name.toLowerCase().endsWith(".zip")) {
    showMessage("Please select a ZIP file.");
    return;
  }

  if (!window.JSZip) {
    showMessage("JSZip library is missing.");
    return;
  }

  try {
    const zip = await JSZip.loadAsync(file);

    const newFiles = {};

    for (const [path, entry] of Object.entries(zip.files)) {
      if (entry.dir) {
        newFiles[path] = {
          dir: true,
          content: ""
        };
      } else if (isTextFile(path)) {
        newFiles[path] = {
          dir: false,
          content: await entry.async("text")
        };
      } else {
        newFiles[path] = {
          dir: false,
          content: await entry.async("uint8array")
        };
      }
    }

    if (!Object.keys(newFiles).length) {
      showMessage("ZIP file is empty.");
      return;
    }

    zipFiles = newFiles;

    projectZip = zip;

    selectedFile = null;

    clearBlobUrls();

    renderFileList();

    const indexPath = findIndexFile();

    if (indexPath) {
      await openFile(indexPath);
    } else {
      setEditorValue("");
    }

    await saveCode();

    await previewProject();

    input.value = "";

    showMessage("ZIP uploaded successfully.");

  } catch (error) {
    console.error(error);
    showMessage(error.message || "ZIP upload failed.");
  }
}

function resolveAssetPath(basePath, relativePath) {
  relativePath = String(relativePath || "").trim();

  if (
    !relativePath ||
    relativePath.startsWith("#") ||
    /^(data:|blob:|https?:|\/\/|mailto:|tel:|javascript:)/i.test(relativePath)
  ) {
    return null;
  }

  const clean = relativePath.split("?")[0].split("#")[0];

  let path;

  if (clean.startsWith("/")) {
    path = normalizePath(clean);
  } else {
    const base = basePath.includes("/")
      ? basePath.substring(0, basePath.lastIndexOf("/") + 1)
      : "";

    path = normalizePath(base + clean);
  }

  if (!path || path.split("/").includes("..")) return null;

  return path;
}

function getBlobUrl(path) {
  path = normalizePath(path);

  if (blobUrls[path]) return blobUrls[path];

  const file = zipFiles[path];

  if (!file || file.dir) return null;

  const extension = path.split(".").pop().toLowerCase();

  const mimeTypes = {
    html: "text/html",
    htm: "text/html",
    css: "text/css",
    js: "text/javascript",
    json: "application/json",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    ico: "image/x-icon",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    pdf: "application/pdf",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf"
  };

  const mime = mimeTypes[extension] || "application/octet-stream";

  const blob = new Blob(
    [file.content],
    { type: mime }
  );

  const url = URL.createObjectURL(blob);

  blobUrls[path] = url;

  return url;
}

function rewriteCSS(css, basePath) {
  return css.replace(
    /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
    (match, quote, url) => {
      const path = resolveAssetPath(basePath, url);

      if (!path || !zipFiles[path]) return match;

      const blob = getBlobUrl(path);

      return blob ? `url("${blob}")` : match;
    }
  );
}

function findLocalHTML(path) {
  path = normalizePath(path);

  if (zipFiles[path] && !zipFiles[path].dir) return path;

  if (!path) return findIndexFile();

  if (zipFiles[path + "/index.html"]) {
    return path + "/index.html";
  }

  if (!path.includes(".") && zipFiles[path + ".html"]) {
    return path + ".html";
  }

  return null;
}

function preparePreviewHTML(path) {
  let html = getFileContent(path);

  const parser = new DOMParser();

  const doc = parser.parseFromString(html, "text/html");

  doc.querySelectorAll("script[src], link[href], img[src], source[src], video[src], audio[src]").forEach(element => {
    const attribute = element.hasAttribute("src") ? "src" : "href";

    const original = element.getAttribute(attribute);

    const localPath = resolveAssetPath(path, original);

    if (!localPath || !zipFiles[localPath]) return;

    if (/\.css$/i.test(localPath)) {
      const style = doc.createElement("style");

      style.textContent = rewriteCSS(
        getFileContent(localPath),
        localPath
      );

      element.replaceWith(style);

    } else {
      const url = getBlobUrl(localPath);

      if (url) element.setAttribute(attribute, url);
    }
  });

  doc.querySelectorAll("style").forEach(style => {
    style.textContent = rewriteCSS(style.textContent, path);
  });

  doc.querySelectorAll("[srcset]").forEach(element => {
    const value = element.getAttribute("srcset");

    const rewritten = value.split(",").map(item => {
      const parts = item.trim().split(/\s+/);

      const localPath = resolveAssetPath(path, parts[0]);

      if (localPath && zipFiles[localPath]) {
        parts[0] = getBlobUrl(localPath);
      }

      return parts.join(" ");
    }).join(", ");

    element.setAttribute("srcset", rewritten);
  });

  const navigationScript = `
<script>
document.addEventListener("click", function(event) {
  const link = event.target.closest("a");

  if (!link) return;

  const href = link.getAttribute("href");

  if (!href || href.startsWith("#")) return;

  if (/^(https?:|mailto:|tel:|\/\/)/i.test(href)) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return;
  }

  event.preventDefault();

  parent.postMessage({
    type: "LEXVORA_PREVIEW_NAV",
    href: href,
    current: "${path.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"
  }, "*");
});
<\/script>`;

  doc.body.insertAdjacentHTML("beforeend", navigationScript);

  return "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
}

function clearPreview() {
  const frame = getPreviewFrame();

  if (!frame) return;

  frame.srcdoc = "";

  previewPath = "index.html";
}

async function previewProject(path = null) {
  syncEditor();

  const frame = getPreviewFrame();

  if (!frame) {
    showMessage("Preview frame not found.");
    return;
  }

  if (!path) {
    path = findIndexFile();
  }

  if (!path) {
    clearPreview();
    showMessage("index.html not found. Create an index.html file.");
    return;
  }

  path = findLocalHTML(path);

  if (!path) {
    clearPreview();
    showMessage("HTML page not found.");
    return;
  }

  previewPath = path;

  try {
    const html = preparePreviewHTML(path);

    frame.srcdoc = html;

  } catch (error) {
    console.error(error);
    clearPreview();
    showMessage("Preview dike failed: " + error.message);
  }
}

function handlePreviewNavigation(event) {
  const frame = getPreviewFrame();

  if (!frame || event.source !== frame.contentWindow) return;

  const message = event.data;

  if (!message || message.type !== "LEXVORA_PREVIEW_NAV") return;

  const href = message.href;

  if (!href) return;

  if (href.startsWith("#")) return;

  const targetPath = resolveAssetPath(
    message.current || previewPath,
    href
  );

  if (!targetPath) return;

  const htmlPath = findLocalHTML(targetPath);

  if (htmlPath) {
    previewProject(htmlPath);
  } else if (zipFiles[targetPath]) {
    showMessage("This link points to a file, not an HTML page.");
  } else {
    showMessage("Page not found: " + targetPath);
  }
}

async function downloadZip() {
  try {
    syncEditor();

    if (!window.JSZip) {
      throw new Error("JSZip library is missing.");
    }

    const zip = new JSZip();

    Object.entries(zipFiles).forEach(([path, file]) => {
      if (file.dir) {
        zip.folder(path);
      } else {
        zip.file(path, file.content);
      }
    });

    const blob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE"
    });

    const url = URL.createObjectURL(blob);

    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = "LEXVORA-project.zip";

    document.body.appendChild(anchor);

    anchor.click();

    anchor.remove();

    setTimeout(() => URL.revokeObjectURL(url), 2000);

    showMessage("ZIP downloaded.");

  } catch (error) {
    console.error(error);
    showMessage(error.message || "Download failed.");
  }
}

async function renameProject() {
  const value = prompt(
    "Enter new project name:",
    currentProject?.title || ""
  );

  if (!value || !value.trim()) return;

  try {
    const { data, error } = await db
      .from("projects")
      .update({
        title: value.trim(),
        updated_at: new Date().toISOString()
      })
      .eq("id", projectId)
      .eq("user_id", currentUser.id)
      .select()
      .single();

    if (error) throw error;

    currentProject = data;

    updateProjectInformation();

    showMessage("Project renamed.");

  } catch (error) {
    showMessage(error.message);
  }
}

async function deleteProject() {
  if (!confirm("Are you sure you want to delete this project?")) {
    return;
  }

  try {
    if (currentProject.file_path) {
      await db.storage
        .from("project-files")
        .remove([currentProject.file_path]);
    }

    const { error } = await db
      .from("projects")
      .delete()
      .eq("id", projectId)
      .eq("user_id", currentUser.id);

    if (error) throw error;

    location.href = "index.html";

  } catch (error) {
    showMessage(error.message || "Project deletion failed.");
  }
}

function bindEvents() {
  const bind = (ids, callback) => {
    const element = getElement(...ids);

    if (element && !element.dataset.lexvoraBound) {
      element.dataset.lexvoraBound = "true";

      element.addEventListener("click", callback);
    }
  };

  bind(["newFileBtn", "newFile"], newFile);

  bind(["newFolderBtn", "newFolder"], newFolder);

  bind(["renameFileBtn", "renameFile"], renameFile);

  bind(["deleteFileBtn", "deleteFile"], deleteFile);

  bind(["saveBtn", "saveChangesBtn", "saveChanges"], saveCode);

  bind(["previewBtn", "refreshPreviewBtn", "refreshPreview"], () => {
    previewProject();
  });

  bind(["downloadZipBtn", "downloadBtn"], downloadZip);

  bind(["uploadZipBtn", "uploadBtn"], uploadZip);

  bind(["renameProjectBtn", "editProjectBtn"], renameProject);

  bind(["deleteProjectBtn"], deleteProject);

  const uploadInput = getElement("zipInput", "uploadZipInput");

  if (uploadInput && !uploadInput.dataset.lexvoraBound) {
    uploadInput.dataset.lexvoraBound = "true";

    uploadInput.addEventListener("change", uploadZip);
  }

  window.addEventListener(
    "message",
    handlePreviewNavigation
  );

  if (editor) {
    editor.on("change", () => {
      const status = getElement("fileStatus", "editorStatus");

      if (status) status.textContent = "Unsaved changes";
    });
  }
}

window.addEventListener("beforeunload", clearBlobUrls);

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeProject);
} else {
  initializeProject();
}
