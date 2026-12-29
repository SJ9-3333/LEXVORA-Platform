// ==========================================
// LEXVORA PLATFORM - PROJECT WORKSPACE
// ==========================================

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
let initialized = false;

const projectId = new URLSearchParams(location.search).get("id");

const $ = id => document.getElementById(id);


// ==========================================
// MESSAGE
// ==========================================

function showMessage(message) {
  const status = $("fileManagerStatus");

  if (status) {
    status.textContent = message;
  } else {
    alert(message);
  }
}

// ==========================================
// EDITOR INITIALIZATION
// ==========================================

function initializeEditor() {
  const textarea = $("codeEditor");

  if (!textarea) {
    throw new Error("Code Editor not found.");
  }

  if (editor) {
    editor.refresh();
    return;
  }

  if (!window.CodeMirror) {
    throw new Error("CodeMirror library not loaded.");
  }

  editor = window.CodeMirror.fromTextArea(textarea, {
    lineNumbers: true,
    mode: "htmlmixed",
    theme: "default",
    lineWrapping: true,
    tabSize: 2,
    indentUnit: 2,
    autoCloseTags: true,
    autoCloseBrackets: true
  });

  editor.setSize("100%", "680px");

  editor.on("change", () => {
    const status = $("editorStatus");

    if (status) {
      status.textContent = "● Unsaved changes";
    }
  });

  setTimeout(() => {
    if (editor) {
      editor.refresh();
    }
  }, 100);
}


// ==========================================
// EDITOR VALUE
// ==========================================

function setEditorValue(value) {
  if (!editor) return;

  editor.setValue(value || "");
  editor.refresh();
}


function getEditorValue() {
  return editor ? editor.getValue() : "";
}


// ==========================================
// EDITOR MODE
// ==========================================

function setEditorMode(path) {
  if (!editor) return;

  let mode = "htmlmixed";

  if (/\.css$/i.test(path)) {
    mode = "css";
  } else if (/\.js$/i.test(path)) {
    mode = "javascript";
  } else if (/\.json$/i.test(path)) {
    mode = "application/json";
  } else if (/\.xml$/i.test(path)) {
    mode = "xml";
  } else if (/\.md$/i.test(path)) {
    mode = "markdown";
  } else if (!/\.html?$/i.test(path)) {
    mode = "text";
  }

  editor.setOption("mode", mode);
}



// ==========================================
// PATH HELPERS
// ==========================================

function normalizePath(path) {
  return String(path || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
}


function isTextFile(path) {
  return /\.(html?|css|js|json|txt|md|xml|svg|php|py|java|ts|jsx|tsx|yml|yaml|sql)$/i.test(path);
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


// ==========================================
// STARTER FILES
// ==========================================

function createStarterWorkspace() {
  zipFiles = {};

  zipFiles["index.html"] = {
    dir: false,
    content: `<!DOCTYPE html>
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
</html>`
  };

  zipFiles["style.css"] = {
    dir: false,
    content: `body {
  margin: 0;
  padding: 40px;
  font-family: Arial, sans-serif;
  background: #f5f7ff;
  color: #17213b;
}

h1 {
  color: #7138ff;
}`
  };

  zipFiles["script.js"] = {
    dir: false,
    content: `console.log("Welcome to LEXVORA Platform!");`
  };
}

// ==========================================
// AUTHENTICATION & PROJECT INITIALIZATION
// ==========================================

async function initializeProject() {
  if (initialized) return;

  initialized = true;

  try {
    if (!projectId) {
      throw new Error("Project ID missing.");
    }

    // Initialize Code Editor
    initializeEditor();

    // Check Authentication
    const { data, error } = await db.auth.getSession();

    if (error) {
      throw error;
    }

    currentUser = data.session?.user;

    if (!currentUser) {
      location.href = "auth.html";
      return;
    }

    // Load Project Data
    await loadProject();

    // Bind Workspace Events
    bindEvents();

    // Render Project Files
    renderFileList();

    // Open First HTML File
    const firstFile = findIndexFile();

    if (firstFile) {
      await openFile(firstFile);

      // Start Live Preview
      await previewProject();
    }

    // Update Project Information
    updateProjectInfo();

    showMessage("Workspace ready.");

    // Refresh Editor Layout
    setTimeout(() => {
      if (editor) {
        editor.refresh();
      }
    }, 200);

  } catch (error) {
    console.error("Project Initialization Error:", error);

    initialized = false;

    showMessage(
      error.message || "Workspace loading failed."
    );
  }
}


// ==========================================
// LOAD PROJECT
// ==========================================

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


function updateProjectInfo() {
  if (!currentProject) return;

  $("projectTitle").textContent =
    currentProject.title || "My Project";

  $("projectDescription").textContent =
    currentProject.description || "No description";

  $("ownerName").textContent =
    currentUser.user_metadata?.full_name ||
    currentUser.email ||
    "User";

  $("projectDate").textContent =
    currentProject.created_at
      ? new Date(currentProject.created_at).toLocaleDateString()
      : "-";
}


// ==========================================
// LOAD ZIP
// ==========================================

async function extractZip() {
  if (!window.JSZip) {
    throw new Error("JSZip library missing.");
  }

  const { data, error } = await db.storage
    .from("project-files")
    .download(currentProject.file_path);

  if (error) throw error;

  projectZip = await JSZip.loadAsync(data);

  zipFiles = {};

  for (const [path, file] of Object.entries(projectZip.files)) {
    if (file.dir) {
      zipFiles[path] = {
        dir: true,
        content: ""
      };
    } else if (isTextFile(path)) {
      zipFiles[path] = {
        dir: false,
        content: await file.async("text")
      };
    } else {
      zipFiles[path] = {
        dir: false,
        content: await file.async("uint8array")
      };
    }
  }

  clearBlobUrls();
}


// ==========================================
// FIND INDEX FILE
// ==========================================

function findIndexFile() {
  if (zipFiles["index.html"]) return "index.html";

  return Object.keys(zipFiles).find(path =>
    /(^|\/)index\.html?$/i.test(path)
  ) || null;
}


// ==========================================
// SYNC EDITOR
// ==========================================

function syncEditor() {
  if (!selectedFile || !editor) return;

  if (!zipFiles[selectedFile]) return;

  if (zipFiles[selectedFile].dir) return;

  zipFiles[selectedFile].content = editor.getValue();
}


// ==========================================
// FILE MANAGER
// ==========================================

function renderFileList() {
  const manager = $("fileManagerList");
  const bottomList = $("fileList");

  const paths = Object.keys(zipFiles).sort((a, b) => {
    if (zipFiles[a].dir && !zipFiles[b].dir) return -1;
    if (!zipFiles[a].dir && zipFiles[b].dir) return 1;
    return a.localeCompare(b);
  });

  if (manager) manager.innerHTML = "";
  if (bottomList) bottomList.innerHTML = "";

  if (!paths.length) {
    if (manager) manager.textContent = "No files created.";
    if (bottomList) bottomList.textContent = "No files created.";
    return;
  }

  paths.forEach(path => {
    const file = zipFiles[path];

    const row = document.createElement("div");

    row.className = "file-row";

    if (selectedFile === path) {
      row.classList.add("active");
    }

    const filename = path.split("/").pop();

    row.textContent =
      (file.dir ? "📁 " : "📄 ") + filename;

    row.title = path;

    if (!file.dir) {
      row.addEventListener("click", () => {
        openFile(path);
      });
    }

    if (manager) {
      manager.appendChild(row);
    }

    if (bottomList) {
      const item = document.createElement("div");

      item.textContent = "📄 " + path;

      item.style.padding = "5px";
      item.style.cursor = "pointer";
      item.style.overflowWrap = "anywhere";

      item.addEventListener("click", () => {
        if (!file.dir) openFile(path);
      });

      bottomList.appendChild(item);
    }
  });
}


// ==========================================
// OPEN FILE
// ==========================================

async function openFile(path) {
  path = normalizePath(path);

  syncEditor();

  const file = zipFiles[path];

  if (!file || file.dir) {
    showMessage("File not found.");
    return;
  }

  selectedFile = path;

  if (!isTextFile(path)) {
    setEditorValue("");
    $("editorFileName").textContent = path;
    $("editorStatus").textContent = "Binary file";
    renderFileList();

    showMessage("This file cannot be edited as text.");
    return;
  }

  setEditorValue(file.content);

  setEditorMode(path);

  $("editorFileName").textContent = path;

  $("editorStatus").textContent = "● Ready";

  renderFileList();

  showMessage("File opened: " + path);
}


// ==========================================
// NEW FILE
// ==========================================

function newFile() {
  syncEditor();

  const path = getNewPath(
    "Enter new file name:",
    "new-file.html"
  );

  if (!path) return;

  if (zipFiles[path]) {
    showMessage("This file already exists.");
    return;
  }

  zipFiles[path] = {
    dir: false,
    content: ""
  };

  openFile(path);

  renderFileList();

  showMessage("New empty file created.");
}


// ==========================================
// NEW FOLDER
// ==========================================

function newFolder() {
  syncEditor();

  const path = getNewPath(
    "Enter folder name:",
    "assets"
  );

  if (!path) return;

  if (zipFiles[path + "/"]) {
    showMessage("Folder already exists.");
    return;
  }

  zipFiles[path + "/"] = {
    dir: true,
    content: ""
  };

  renderFileList();

  showMessage("New folder created.");
}


// ==========================================
// RENAME FILE
// ==========================================

async function renameFile() {
  if (!selectedFile) {
    showMessage("Please select a file first.");
    return;
  }

  const oldPath = selectedFile;

  const newPath = getNewPath(
    "Enter new file name:",
    oldPath
  );

  if (!newPath || newPath === oldPath) return;

  if (zipFiles[newPath]) {
    showMessage("File already exists.");
    return;
  }

  syncEditor();

  zipFiles[newPath] = zipFiles[oldPath];

  delete zipFiles[oldPath];

  selectedFile = newPath;

  renderFileList();

  await openFile(newPath);

  clearBlobUrls();

  await previewProject();

  showMessage("File renamed successfully.");
}


// ==========================================
// DELETE FILE
// ==========================================

async function deleteFile() {
  if (!selectedFile) {
    showMessage("Select a file first.");
    return;
  }

  const path = selectedFile;

  if (!confirm("Delete " + path + "?")) return;

  syncEditor();

  delete zipFiles[path];

  selectedFile = null;

  setEditorValue("");

  $("editorFileName").textContent = "Select a file to edit";
  $("editorStatus").textContent = "● Ready";

  clearBlobUrls();

  renderFileList();

  await previewProject();

  showMessage("File deleted.");
}


// ==========================================
// SAVE CHANGES
// ==========================================

async function saveCode() {
  const button = $("saveCodeBtn");

  try {
    button.disabled = true;

    syncEditor();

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
      compressionOptions: { level: 6 }
    });

    const uploadPath =
      `${currentUser.id}/${projectId}/${Date.now()}-project.zip`;

    const { error: uploadError } = await db.storage
      .from("project-files")
      .upload(uploadPath, blob, {
        contentType: "application/zip",
        upsert: false
      });

    if (uploadError) throw uploadError;

    const oldPath = currentProject.file_path;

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

    if (oldPath && oldPath !== uploadPath) {
      await db.storage
        .from("project-files")
        .remove([oldPath]);
    }

    $("editorStatus").textContent = "● Saved";

    updateProjectInfo();

    showMessage("Project saved successfully.");

  } catch (error) {
    console.error(error);
    showMessage(error.message || "Save failed.");
  } finally {
    button.disabled = false;
  }
}


// ==========================================
// UPLOAD ZIP
// ==========================================

function uploadZip() {
  $("zipInput").click();
}


async function handleZipUpload(event) {
  const file = event.target.files[0];

  if (!file) return;

  try {
    if (!file.name.toLowerCase().endsWith(".zip")) {
      throw new Error("Please select a ZIP file.");
    }

    const zip = await JSZip.loadAsync(file);

    zipFiles = {};

    for (const [path, entry] of Object.entries(zip.files)) {
      if (entry.dir) {
        zipFiles[path] = {
          dir: true,
          content: ""
        };
      } else if (isTextFile(path)) {
        zipFiles[path] = {
          dir: false,
          content: await entry.async("text")
        };
      } else {
        zipFiles[path] = {
          dir: false,
          content: await entry.async("uint8array")
        };
      }
    }

    selectedFile = null;

    clearBlobUrls();

    renderFileList();

    const index = findIndexFile();

    if (index) {
      await openFile(index);
    } else {
      setEditorValue("");
      $("editorFileName").textContent = "Select a file to edit";
    }

    await saveCode();

    await previewProject();

    showMessage("ZIP uploaded successfully.");

  } catch (error) {
    console.error(error);
    showMessage(error.message || "ZIP upload failed.");
  }

  event.target.value = "";
}


// ==========================================
// BLOB URLS
// ==========================================

function clearBlobUrls() {
  Object.values(blobUrls).forEach(url => {
    URL.revokeObjectURL(url);
  });

  blobUrls = {};
}


function resolveAssetPath(basePath, relativePath) {
  relativePath = String(relativePath || "").trim();

  if (
    !relativePath ||
    relativePath.startsWith("#") ||
    /^(https?:|data:|blob:|mailto:|tel:|\/\/|javascript:)/i.test(relativePath)
  ) {
    return null;
  }

  const clean = relativePath.split("?")[0].split("#")[0];

  const base = basePath.includes("/")
    ? basePath.substring(0, basePath.lastIndexOf("/") + 1)
    : "";

  const parts = (
    clean.startsWith("/") ? clean.slice(1) : base + clean
  ).split("/");

  const result = [];

  for (const part of parts) {
    if (!part || part === ".") continue;

    if (part === "..") {
      if (!result.length) return null;
      result.pop();
    } else {
      result.push(part);
    }
  }

  return result.join("/");
}


function getBlobUrl(path) {
  if (blobUrls[path]) return blobUrls[path];

  const file = zipFiles[path];

  if (!file || file.dir) return null;

  const extension = path.split(".").pop().toLowerCase();

  const types = {
    css: "text/css",
    js: "text/javascript",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    svg: "image/svg+xml",
    webp: "image/webp",
    ico: "image/x-icon",
    woff: "font/woff",
    woff2: "font/woff2",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    pdf: "application/pdf"
  };

  const blob = new Blob(
    [file.content],
    { type: types[extension] || "application/octet-stream" }
  );

  const url = URL.createObjectURL(blob);

  blobUrls[path] = url;

  return url;
}


// ==========================================
// CSS ASSETS
// ==========================================

function rewriteCSS(css, basePath) {
  return css.replace(
    /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
    (match, quote, original) => {
      const path = resolveAssetPath(basePath, original);

      if (!path || !zipFiles[path]) return match;

      const url = getBlobUrl(path);

      return url ? `url("${url}")` : match;
    }
  );
}


// ==========================================
// PREVIEW HTML
// ==========================================

function findHTMLPage(path) {
  path = normalizePath(path);

  if (zipFiles[path] && !zipFiles[path].dir && /\.html?$/i.test(path)) {
    return path;
  }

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
  const parser = new DOMParser();

  const doc = parser.parseFromString(
    zipFiles[path].content,
    "text/html"
  );

  doc.querySelectorAll("link[href]").forEach(element => {
    const original = element.getAttribute("href");

    const local = resolveAssetPath(path, original);

    if (!local || !zipFiles[local]) return;

    if (/\.css$/i.test(local)) {
      const style = doc.createElement("style");

      style.textContent = rewriteCSS(
        zipFiles[local].content,
        local
      );

      element.replaceWith(style);
    } else {
      const url = getBlobUrl(local);

      if (url) element.href = url;
    }
  });

  doc.querySelectorAll("[src]").forEach(element => {
    const original = element.getAttribute("src");

    const local = resolveAssetPath(path, original);

    if (!local || !zipFiles[local]) return;

    if (/\.js$/i.test(local) && element.tagName === "SCRIPT") {
      element.textContent = zipFiles[local].content;
      element.removeAttribute("src");
    } else {
      const url = getBlobUrl(local);

      if (url) element.setAttribute("src", url);
    }
  });

  doc.querySelectorAll("style").forEach(style => {
    style.textContent = rewriteCSS(style.textContent, path);
  });

  doc.querySelectorAll("[srcset]").forEach(element => {
    const value = element.getAttribute("srcset");

    const updated = value.split(",").map(item => {
      const parts = item.trim().split(/\s+/);

      const local = resolveAssetPath(path, parts[0]);

      if (local && zipFiles[local]) {
        parts[0] = getBlobUrl(local);
      }

      return parts.join(" ");
    }).join(", ");

    element.setAttribute("srcset", updated);
  });

  const script = doc.createElement("script");

  script.textContent = `
    document.addEventListener("click", function(event) {
      const link = event.target.closest("a");

      if (!link) return;

      const href = link.getAttribute("href");

      if (!href || href.startsWith("#")) return;

      if (/^(https?:|mailto:|tel:|\\/\\/)/i.test(href)) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        return;
      }

      event.preventDefault();

      parent.postMessage({
        type: "LEXVORA_NAV",
        href: href,
        current: ${JSON.stringify(path)}
      }, "*");
    });
  `;

  doc.body.appendChild(script);

  return "<!DOCTYPE html>" + doc.documentElement.outerHTML;
}


// ==========================================
// LIVE PREVIEW
// ==========================================

function clearPreview() {
  $("previewFrame").srcdoc = "";
}


async function previewProject(path = null) {
  syncEditor();

  if (!path) {
    path = findIndexFile();
  }

  if (!path) {
    clearPreview();
    showMessage("index.html not found. Create an index.html file.");
    return;
  }

  path = findHTMLPage(path);

  if (!path) {
    clearPreview();
    showMessage("HTML page not found.");
    return;
  }

  try {
    previewPath = path;

    const html = preparePreviewHTML(path);

    $("previewFrame").srcdoc = html;

    showMessage("Preview updated.");

  } catch (error) {
    console.error(error);
    clearPreview();
    showMessage("Preview error: " + error.message);
  }
}


// ==========================================
// PREVIEW NAVIGATION
// ==========================================

window.addEventListener("message", event => {
  const frame = $("previewFrame");

  if (!frame || event.source !== frame.contentWindow) return;

  const data = event.data;

  if (!data || data.type !== "LEXVORA_NAV") return;

  const target = resolveAssetPath(
    data.current || previewPath,
    data.href
  );

  if (!target) return;

  const page = findHTMLPage(target);

  if (page) {
    previewProject(page);
  } else {
    showMessage("Page not found: " + target);
  }
});


// ==========================================
// DOWNLOAD ZIP
// ==========================================

async function downloadZip() {
  try {
    syncEditor();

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

    const link = document.createElement("a");

    link.href = url;
    link.download = "LEXVORA-project.zip";

    document.body.appendChild(link);

    link.click();

    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 2000);

    showMessage("ZIP downloaded.");

  } catch (error) {
    showMessage(error.message || "Download failed.");
  }
}


// ==========================================
// RENAME PROJECT
// ==========================================

async function renameProject() {
  const name = prompt(
    "Enter project name:",
    currentProject.title
  );

  if (!name || !name.trim()) return;

  try {
    const { data, error } = await db
      .from("projects")
      .update({
        title: name.trim(),
        updated_at: new Date().toISOString()
      })
      .eq("id", projectId)
      .eq("user_id", currentUser.id)
      .select()
      .single();

    if (error) throw error;

    currentProject = data;

    updateProjectInfo();

    showMessage("Project renamed.");

  } catch (error) {
    showMessage(error.message);
  }
}


// ==========================================
// DELETE PROJECT
// ==========================================

async function deleteProject() {
  if (!confirm("Delete this entire project?")) return;

  try {
    if (currentProject.file_path) {
      const { error: storageError } = await db.storage
        .from("project-files")
        .remove([currentProject.file_path]);

      if (storageError) throw storageError;
    }

    const { error } = await db
      .from("projects")
      .delete()
      .eq("id", projectId)
      .eq("user_id", currentUser.id);

    if (error) throw error;

    location.href = "index.html";

  } catch (error) {
    showMessage(error.message || "Project delete failed.");
  }
}


// ==========================================
// EVENT BINDINGS
// ==========================================

function bindEvents() {
  $("newFileBtn").addEventListener("click", newFile);

  $("newFolderBtn").addEventListener("click", newFolder);

  $("renameFileBtn").addEventListener("click", renameFile);

  $("deleteFileBtn").addEventListener("click", deleteFile);

  $("saveCodeBtn").addEventListener("click", saveCode);

  $("previewBtn").addEventListener("click", () => {
    previewProject();
  });

  $("refreshPreviewBtn").addEventListener("click", () => {
    previewProject();
  });

  $("uploadBtn").addEventListener("click", uploadZip);

  $("zipInput").addEventListener("change", handleZipUpload);

  $("downloadZipBtn").addEventListener("click", downloadZip);

  $("renameBtn").addEventListener("click", renameProject);

  $("deleteBtn").addEventListener("click", deleteProject);
}
// ==========================================
// LEXVORA PLATFORM - FEATURE FUNCTIONALITY
// ==========================================

async function loadFeature(feature) {
    if (!currentUser || !currentProject) return;

    const title = document.getElementById("featureTitle");
    const content = document.getElementById("featureContent");

    if (!title || !content) return;

    title.textContent =
        feature.charAt(0).toUpperCase() + feature.slice(1);

    content.innerHTML = `
        <div class="feature-form">
            <input id="featureInput"
                placeholder="Enter ${feature} title">

            <textarea id="featureBody"
                placeholder="Write details..."></textarea>

            <button id="addFeatureBtn">Add ${feature}</button>
        </div>

        <div id="featureRecords">Loading...</div>
    `;

    document.getElementById("addFeatureBtn")
        .addEventListener("click", () => addFeature(feature));

    await showFeatureRecords(feature);
}

async function addFeature(feature) {
    const input = document.getElementById("featureInput");
    const body = document.getElementById("featureBody");

    const featureTitle = input.value.trim();
    const featureBody = body.value.trim();

    if (!featureTitle) {
        alert("Please enter a title.");
        return;
    }

    const { error } = await db
        .from("project_features")
        .insert({
            project_id: currentProject.id,
            user_id: currentUser.id,
            feature: feature,
            title: featureTitle,
            body: featureBody
        });

    if (error) {
        alert(error.message);
        return;
    }

    input.value = "";
    body.value = "";

    await showFeatureRecords(feature);
}

async function showFeatureRecords(feature) {
    const box = document.getElementById("featureRecords");

    if (!box) return;

    const { data, error } = await db
        .from("project_features")
        .select("*")
        .eq("project_id", currentProject.id)
        .eq("feature", feature)
        .order("created_at", { ascending: false });

    if (error) {
        box.textContent = error.message;
        return;
    }

    if (!data || data.length === 0) {
        box.innerHTML = "<p>No records found.</p>";
        return;
    }

    box.innerHTML = data.map(item => `
        <div class="feature-record">
            <h3>${escapeFeatureText(item.title)}</h3>
            <p>${escapeFeatureText(item.body || "")}</p>
            <small>Status: ${escapeFeatureText(item.status)}</small>

            ${
                item.user_id === currentUser.id
                ? `<button onclick="deleteFeature('${item.id}','${feature}')">
                    Delete
                   </button>`
                : ""
            }
        </div>
    `).join("");
}

async function deleteFeature(id, feature) {
    if (!confirm("Delete this record?")) return;

    const { error } = await db
        .from("project_features")
        .delete()
        .eq("id", id)
        .eq("user_id", currentUser.id);

    if (error) {
        alert(error.message);
        return;
    }

    await showFeatureRecords(feature);
}

function escapeFeatureText(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

// ==========================================
// STARS
// ==========================================

async function toggleProjectStar() {
    const { data: existing, error: findError } = await db
        .from("project_stars")
        .select("id")
        .eq("project_id", currentProject.id)
        .eq("user_id", currentUser.id)
        .maybeSingle();

    if (findError) {
        alert(findError.message);
        return;
    }

    if (existing) {
        const { error } = await db
            .from("project_stars")
            .delete()
            .eq("id", existing.id);

        if (error) alert(error.message);
    } else {
        const { error } = await db
            .from("project_stars")
            .insert({
                project_id: currentProject.id,
                user_id: currentUser.id
            });

        if (error) alert(error.message);
    }

    await showStarCount();
}

async function showStarCount() {
    const { count, error } = await db
        .from("project_stars")
        .select("*", { count: "exact", head: true })
        .eq("project_id", currentProject.id);

    if (!error) {
        const button = document.querySelector('[data-feature="stars"]');
        if (button) button.textContent = `⭐ Stars (${count || 0})`;
    }
}

// ==========================================
// FEATURE BUTTONS
// ==========================================

function bindFeatureButtons() {
  bindFeatureButtons();
    document.querySelectorAll("[data-feature]").forEach(button => {
        button.addEventListener("click", async () => {
            const feature = button.dataset.feature;

            if (feature === "stars") {
                await toggleProjectStar();
                return;
            }

            if (feature === "search") {
                const query = prompt("Search project records:");
                if (query) await searchProjectRecords(query);
                return;
            }

            await loadFeature(feature);
        });
    });

    showStarCount();
}

// ==========================================
// PROJECT SEARCH
// ==========================================

async function searchProjectRecords(query) {
    const { data, error } = await db
        .from("project_features")
        .select("*")
        .eq("project_id", currentProject.id)
        .ilike("title", `%${query}%`);

    if (error) {
        alert(error.message);
        return;
    }

    const content = document.getElementById("featureContent");

    content.innerHTML = (data || []).map(item => `
        <div class="feature-record">
            <h3>${escapeFeatureText(item.title)}</h3>
            <p>${escapeFeatureText(item.body || "")}</p>
        </div>
    `).join("") || "<p>No results found.</p>";
}

// ==========================================
// START
// ==========================================

window.addEventListener("beforeunload", clearBlobUrls);

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeProject);
} else {
  initializeProject();
}
