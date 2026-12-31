// ==========================================
// LEXVORA PLATFORM - PROJECT WORKSPACE
// Complete project.js replacement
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
let activeFeature = null;

const projectId = new URLSearchParams(location.search).get("id");
const $ = id => document.getElementById(id);

const featureTables = {
  issues: {
    table: "project_issues",
    label: "Issues",
    fields: [
      { key: "title", label: "Issue title", type: "text", required: true },
      { key: "description", label: "Description", type: "textarea" },
      {
        key: "status",
        label: "Status",
        type: "select",
        options: ["open", "in progress", "closed"],
        default: "open"
      }
    ],
    display: ["title", "description", "status"]
  },

  pulls: {
    table: "pull_requests",
    label: "Pull Requests",
    fields: [
      { key: "title", label: "Pull request title", type: "text", required: true },
      { key: "description", label: "Description", type: "textarea" },
      {
        key: "status",
        label: "Status",
        type: "select",
        options: ["open", "review", "merged", "closed"],
        default: "open"
      }
    ],
    display: ["title", "description", "status"]
  },

  branches: {
    table: "project_branches",
    label: "Branches",
    fields: [
      {
        key: "branch_name",
        label: "Branch name",
        type: "text",
        required: true
      }
    ],
    display: ["branch_name"]
  },

  commits: {
    table: "project_commits",
    label: "Commit History",
    fields: [
      {
        key: "commit_message",
        label: "Commit message",
        type: "text",
        required: true
      }
    ],
    display: ["commit_message"]
  },

  releases: {
    table: "project_releases",
    label: "Releases",
    fields: [
      {
        key: "version",
        label: "Version (e.g. v1.0.0)",
        type: "text",
        required: true
      },
      {
        key: "description",
        label: "Release notes",
        type: "textarea"
      }
    ],
    display: ["version", "description"]
  }
};

// ==========================================
// COMMON FUNCTIONS
// ==========================================

function showMessage(message) {
  const status = $("fileManagerStatus");

  if (status) {
    status.textContent = message;
  } else {
    console.log(message);
  }
}

function escapeFeatureText(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

// ==========================================
// CODE EDITOR
// ==========================================

function initializeEditor() {
  const textarea = $("codeEditor");

  if (!textarea) {
    throw new Error("Code Editor element #codeEditor not found.");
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
    if ($("editorStatus")) {
      $("editorStatus").textContent = "● Unsaved changes";
    }
  });

  setTimeout(() => {
    if (editor) editor.refresh();
  }, 100);
}

function setEditorValue(value) {
  if (!editor) return;

  editor.setValue(value || "");
  editor.refresh();
}

function getEditorValue() {
  return editor ? editor.getValue() : "";
}

function setEditorMode(path) {
  if (!editor) return;

  let mode = "htmlmixed";

  if (/\.css$/i.test(path)) {
    mode = "css";
  } else if (/\.js$/i.test(path)) {
    mode = "javascript";
  } else if (/\.json$/i.test(path)) {
    mode = "application/json";
  } else if (/\.xml$/i.test(path) || /\.svg$/i.test(path)) {
    mode = "xml";
  } else if (/\.md$/i.test(path)) {
    mode = "markdown";
  } else if (!/\.html?$/i.test(path)) {
    mode = "text";
  }

  editor.setOption("mode", mode);
}

// ==========================================
// FILE PATH FUNCTIONS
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

  const raw = value.trim().replace(/\\/g, "/");
  const path = normalizePath(raw);

  if (
    !path ||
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
// STARTER WORKSPACE
// ==========================================

function createStarterWorkspace() {
  zipFiles = {
    "index.html": {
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
    },

    "style.css": {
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
    },

    "script.js": {
      dir: false,
      content: `console.log("Welcome to LEXVORA Platform!");`
    }
  };
}

// ==========================================
// INITIALIZE PROJECT
// ==========================================

async function initializeProject() {
  if (initialized) return;

  initialized = true;

  try {
    if (!projectId) {
      throw new Error("Project ID missing in page URL.");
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
    bindFeatureButtons();
    renderFileList();

    const firstFile = findIndexFile();

    if (firstFile) {
      await openFile(firstFile);
      await previewProject();
    }

    updateProjectInfo();
    showMessage("Workspace ready.");

    setTimeout(() => {
      if (editor) editor.refresh();
    }, 200);

  } catch (error) {
    console.error("Project initialization error:", error);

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

  updateProjectInfo();
}

function updateProjectInfo() {
  if (!currentProject) return;

  if ($("projectTitle")) {
    $("projectTitle").textContent =
      currentProject.title || "My Project";
  }

  if ($("projectDescription")) {
    $("projectDescription").textContent =
      currentProject.description || "No description";
  }

  if ($("ownerName")) {
    $("ownerName").textContent =
      currentUser?.user_metadata?.full_name ||
      currentUser?.email ||
      "User";
  }

  if ($("projectDate")) {
    $("projectDate").textContent =
      currentProject.created_at
        ? new Date(currentProject.created_at).toLocaleDateString()
        : "-";
  }
}

// ==========================================
// EXTRACT ZIP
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

  for (const [path, entry] of Object.entries(projectZip.files)) {

    if (entry.dir) {
      zipFiles[normalizePath(path) + "/"] = {
        dir: true,
        content: ""
      };

    } else if (isTextFile(path)) {
      zipFiles[normalizePath(path)] = {
        dir: false,
        content: await entry.async("text")
      };

    } else {
      zipFiles[normalizePath(path)] = {
        dir: false,
        content: await entry.async("uint8array")
      };
    }
  }

  clearBlobUrls();
}

// ==========================================
// FIND INDEX FILE
// ==========================================

function findIndexFile() {
  if (zipFiles["index.html"]) {
    return "index.html";
  }

  return Object.keys(zipFiles).find(path =>
    !zipFiles[path].dir &&
    /(^|\/)index\.html?$/i.test(path)
  ) || null;
}

// ==========================================
// SYNC EDITOR
// ==========================================

function syncEditor() {
  if (
    !selectedFile ||
    !editor ||
    !zipFiles[selectedFile] ||
    zipFiles[selectedFile].dir
  ) {
    return;
  }

  if (isTextFile(selectedFile)) {
    zipFiles[selectedFile].content = editor.getValue();
  }
}

// ==========================================
// FILE LIST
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

    row.className =
      "file-row" +
      (selectedFile === path ? " active" : "");

    row.textContent =
      (file.dir ? "📁 " : "📄 ") +
      path.replace(/\/$/, "").split("/").pop();

    row.title = path;

    if (!file.dir) {
      row.addEventListener("click", () => openFile(path));
    }

    if (manager) {
      manager.appendChild(row);
    }

    if (bottomList) {
      const item = document.createElement("div");

      item.textContent =
        (file.dir ? "📁 " : "📄 ") + path;

      item.style.cssText =
        "padding:5px;cursor:pointer;overflow-wrap:anywhere";

      if (!file.dir) {
        item.addEventListener("click", () => openFile(path));
      }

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

    if ($("editorFileName")) {
      $("editorFileName").textContent = path;
    }

    if ($("editorStatus")) {
      $("editorStatus").textContent =
        "Binary file — preview/download only";
    }

    renderFileList();

    showMessage(
      "Binary file selected; text editing is unavailable."
    );

    return;
  }

  setEditorValue(file.content);
  setEditorMode(path);

  if ($("editorFileName")) {
    $("editorFileName").textContent = path;
  }

  if ($("editorStatus")) {
    $("editorStatus").textContent = "● Ready";
  }

  renderFileList();

  showMessage("File opened: " + path);
}

// ==========================================
// CREATE NEW FILE
// ==========================================

function createNewFile() {
  const path = getNewPath(
    "Enter new file path:",
    "new-file.html"
  );

  if (!path) return;

  if (zipFiles[path]) {
    alert("This file already exists.");
    return;
  }

  zipFiles[path] = {
    dir: false,
    content: ""
  };

  renderFileList();
  openFile(path);

  showMessage("New file created.");
}

// ==========================================
// CREATE FOLDER
// ==========================================

function createNewFolder() {
  const path = getNewPath(
    "Enter folder name:",
    "new-folder"
  );

  if (!path) return;

  const folderPath = path + "/";

  if (zipFiles[folderPath]) {
    alert("Folder already exists.");
    return;
  }

  zipFiles[folderPath] = {
    dir: true,
    content: ""
  };

  renderFileList();

  showMessage("Folder created.");
}

// ==========================================
// RENAME FILE
// ==========================================

function renameSelectedFile() {
  if (!selectedFile || !zipFiles[selectedFile]) {
    alert("Please select a file first.");
    return;
  }

  const newPath = getNewPath(
    "Enter new file path:",
    selectedFile
  );

  if (!newPath || newPath === selectedFile) return;

  if (zipFiles[newPath]) {
    alert("File already exists.");
    return;
  }

  zipFiles[newPath] = zipFiles[selectedFile];

  delete zipFiles[selectedFile];

  selectedFile = newPath;

  renderFileList();
  openFile(newPath);

  showMessage("File renamed.");
}

// ==========================================
// DELETE FILE
// ==========================================

function deleteSelectedFile() {
  if (!selectedFile || !zipFiles[selectedFile]) {
    alert("Please select a file first.");
    return;
  }

  if (!confirm("Delete selected file?")) return;

  delete zipFiles[selectedFile];

  selectedFile = null;

  setEditorValue("");

  renderFileList();

  showMessage("File deleted.");
}

// ==========================================
// SAVE CURRENT FILE
// ==========================================

function saveCurrentFile() {
  if (!selectedFile || !zipFiles[selectedFile]) {
    alert("Select a file first.");
    return;
  }

  if (!isTextFile(selectedFile)) {
    alert("Binary files cannot be edited.");
    return;
  }

  syncEditor();

  if ($("editorStatus")) {
    $("editorStatus").textContent = "● Saved locally";
  }

  showMessage("Changes saved in workspace. Click Save Project to upload.");
}

// ==========================================
// CLEAR BLOB URLS
// ==========================================

function clearBlobUrls() {
  Object.values(blobUrls).forEach(url => {
    try {
      URL.revokeObjectURL(url);
    } catch (error) {
      console.warn(error);
    }
  });

  blobUrls = {};
}

// ==========================================
// CREATE PREVIEW FILE URL
// ==========================================

function getPreviewUrl(path) {
path = normalizePath(path);

if (!zipFiles[path] || zipFiles[path].dir) {
return null;
}

if (blobUrls[path]) {
return blobUrls[path];
}

const file = zipFiles[path];

let blob;

if (isTextFile(path)) {
blob = new Blob(
[file.content],
{ type: getMimeType(path) }
);
} else {
blob = new Blob(
[file.content],
{ type: getMimeType(path) }
);
}

blobUrls[path] = URL.createObjectURL(blob);

return blobUrls[path];
}
// ==========================================
// MIME TYPE
// ==========================================

function getMimeType(path) {
  const extension = path.split(".").pop().toLowerCase();

  const types = {
    html: "text/html",
    htm: "text/html",
    css: "text/css",
    js: "application/javascript",
    json: "application/json",
    txt: "text/plain",
    md: "text/markdown",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    pdf: "application/pdf",
    xml: "application/xml"
  };

  return types[extension] || "application/octet-stream";
}

// ==========================================
// PREVIEW HTML
// ==========================================

function buildPreviewHTML() {
  syncEditor();

  const indexFile = findIndexFile();

  if (!indexFile) {
    return `
      <!DOCTYPE html>
      <html>
      <body style="font-family:Arial;padding:30px">
        <h2>No index.html found</h2>
        <p>Create an index.html file to preview your website.</p>
      </body>
      </html>
    `;
  }

  let html = String(zipFiles[indexFile].content || "");

  const basePath = indexFile.includes("/")
    ? indexFile.substring(0, indexFile.lastIndexOf("/") + 1)
    : "";

  // Replace local CSS references
  html = html.replace(
    /(<link\b[^>]*href=["'])(?!https?:|\/\/|#|data:|blob:)([^"']+)(["'][^>]*>)/gi,
    (match, start, href, end) => {
      const path = normalizePath(basePath + href.split("?")[0]);

      const url = getPreviewUrl(path);

      return url
        ? start + url + end
        : match;
    }
  );

  // Replace local JavaScript references
  html = html.replace(
    /(<script\b[^>]*src=["'])(?!https?:|\/\/|#|data:|blob:)([^"']+)(["'][^>]*>)/gi,
    (match, start, src, end) => {
      const path = normalizePath(basePath + src.split("?")[0]);

      const url = getPreviewUrl(path);

      return url
        ? start + url + end
        : match;
    }
  );

  // Replace local image references
  html = html.replace(
    /(<img\b[^>]*src=["'])(?!https?:|\/\/|#|data:|blob:)([^"']+)(["'][^>]*>)/gi,
    (match, start, src, end) => {
      const path = normalizePath(basePath + src.split("?")[0]);

      const url = getPreviewUrl(path);

      return url
        ? start + url + end
        : match;
    }
  );

  return html;
}

// ==========================================
// LIVE PREVIEW
// ==========================================

async function previewProject() {
  try {
    const frame = $("previewFrame");

    if (!frame) {
      showMessage("Preview iframe not found.");
      return;
    }

    const html = buildPreviewHTML();

    frame.srcdoc = html;

    showMessage("Live preview updated.");

  } catch (error) {
    console.error("Preview error:", error);

    showMessage(
      "Preview failed: " + error.message
    );
  }
}

// ==========================================
// PREVIEW SELECTED FILE
// ==========================================

function previewSelectedFile() {
  if (!selectedFile) {
    alert("Select a file first.");
    return;
  }

  const url = getPreviewUrl(selectedFile);

  if (!url) {
    alert("File preview unavailable.");
    return;
  }

  window.open(url, "_blank");
}

// ==========================================
// SAVE PROJECT TO SUPABASE
// ==========================================

async function saveProject() {
  if (!currentProject || !currentUser) return;

  try {
    syncEditor();

    if (!window.JSZip) {
      throw new Error("JSZip library not loaded.");
    }

    showMessage("Preparing project ZIP...");

    const zip = new JSZip();

    for (const [path, file] of Object.entries(zipFiles)) {

      if (file.dir) {
        zip.folder(path.replace(/\/$/, ""));
        continue;
      }

      zip.file(path, file.content);
    }

    const zipBlob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: {
        level: 6
      }
    });

    const filePath =
      currentUser.id +
      "/" +
      currentProject.id +
      "/" +
      "project-" +
      Date.now() +
      ".zip";

    showMessage("Uploading project...");

    const { error: uploadError } = await db.storage
      .from("project-files")
      .upload(filePath, zipBlob, {
        contentType: "application/zip",
        upsert: false
      });

    if (uploadError) throw uploadError;

    const { error: updateError } = await db
      .from("projects")
      .update({
        file_path: filePath,
        file_name: "project.zip",
        file_size: zipBlob.size,
        updated_at: new Date().toISOString()
      })
      .eq("id", currentProject.id)
      .eq("user_id", currentUser.id);

    if (updateError) {
      await db.storage
        .from("project-files")
        .remove([filePath]);

      throw updateError;
    }

    const oldPath = currentProject.file_path;

    currentProject.file_path = filePath;
    currentProject.file_name = "project.zip";
    currentProject.file_size = zipBlob.size;

    if (oldPath && oldPath !== filePath) {
      const { error: deleteError } = await db.storage
        .from("project-files")
        .remove([oldPath]);

      if (deleteError) {
        console.warn("Old ZIP cleanup failed:", deleteError.message);
      }
    }

    clearBlobUrls();

    if ($("editorStatus")) {
      $("editorStatus").textContent = "● Saved to cloud";
    }

    showMessage("Project successfully saved to Supabase.");

  } catch (error) {
    console.error("Save project error:", error);

    showMessage(
      "Save failed: " + error.message
    );

    alert("Save failed: " + error.message);
  }
}

// ==========================================
// DOWNLOAD PROJECT ZIP
// ==========================================

async function downloadProject() {
  try {
    if (!currentProject?.file_path) {
      alert("Project ZIP not found. Save project first.");
      return;
    }

    showMessage("Preparing download...");

    const { data, error } = await db.storage
      .from("project-files")
      .download(currentProject.file_path);

    if (error) throw error;

    const url = URL.createObjectURL(data);

    const link = document.createElement("a");

    link.href = url;

    link.download =
      currentProject.file_name || "project.zip";

    document.body.appendChild(link);

    link.click();

    link.remove();

    setTimeout(() => {
            URL.revokeObjectURL(url);
    }, 1000);

    showMessage("Project download started.");

  } catch (error) {
    console.error("Download error:", error);
    alert("Download failed: " + error.message);
  }
}

// ==========================================
// SAVE PROJECT TO SUPABASE
// ==========================================

async function saveProject() {
  if (!currentProject || !currentUser) {
    alert("Project or user not found.");
    return;
  }

  try {
    // Sync current editor content
    if (selectedFile && editor && zipFiles[selectedFile]) {
      syncEditor();
    }

    if (!window.JSZip) {
      throw new Error("JSZip library not loaded.");
    }

    showMessage("Preparing project ZIP...");

    const zip = new JSZip();

    // Add all project files
    for (const [path, file] of Object.entries(zipFiles)) {
      if (file.dir) {
        zip.folder(path.replace(/\/$/, ""));
      } else {
        zip.file(path, file.content);
      }
    }

    const zipBlob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 6 }
    });

    const filePath =
      currentUser.id + "/" +
      currentProject.id + "/" +
      "project-" + Date.now() + ".zip";

    showMessage("Uploading project to Supabase...");

    const { error: uploadError } = await db.storage
      .from("project-files")
      .upload(filePath, zipBlob, {
        contentType: "application/zip",
        upsert: false
      });

    if (uploadError) throw uploadError;

    const oldPath = currentProject.file_path;

    const { data: updatedProject, error: updateError } = await db
      .from("projects")
      .update({
        file_path: filePath,
        file_name: "project.zip",
        file_size: zipBlob.size,
        updated_at: new Date().toISOString()
      })
      .eq("id", currentProject.id)
      .eq("user_id", currentUser.id)
      .select("id");

    if (updateError) {
      await db.storage.from("project-files").remove([filePath]);
      throw updateError;
    }

    if (!updatedProject || updatedProject.length === 0) {
      await db.storage.from("project-files").remove([filePath]);
      throw new Error("Project database record was not updated.");
    }

    currentProject.file_path = filePath;
    currentProject.file_name = "project.zip";
    currentProject.file_size = zipBlob.size;

    if (oldPath && oldPath !== filePath) {
      const { error } = await db.storage
        .from("project-files")
        .remove([oldPath]);

      if (error) console.warn(error.message);
    }

    clearBlobUrls();

    if ($("editorStatus")) {
      $("editorStatus").textContent = "● Saved to cloud";
    }

    showMessage("Project successfully saved to Supabase!");

  } catch (error) {
    console.error("Save project error:", error);
    showMessage("Save failed: " + error.message);
    alert("Save failed: " + error.message);
  }
}
// ==========================================
// UPLOAD ZIP FILE
// ==========================================

async function uploadProjectZip(event) {
  const file = event.target.files?.[0];

  if (!file) return;

  if (!file.name.toLowerCase().endsWith(".zip")) {
    alert("Please select a ZIP file.");
    event.target.value = "";
    return;
  }

  try {
    if (!window.JSZip) {
      throw new Error("JSZip library not loaded.");
    }

    showMessage("Reading ZIP file...");

    const zip = await JSZip.loadAsync(file);

    const newFiles = {};

    for (const [path, entry] of Object.entries(zip.files)) {

      if (entry.dir) {
        newFiles[normalizePath(path) + "/"] = {
          dir: true,
          content: ""
        };

      } else if (isTextFile(path)) {
        newFiles[normalizePath(path)] = {
          dir: false,
          content: await entry.async("text")
        };

      } else {
        newFiles[normalizePath(path)] = {
          dir: false,
          content: await entry.async("uint8array")
        };
      }
    }

    zipFiles = newFiles;

    clearBlobUrls();

    selectedFile = null;

    setEditorValue("");

    renderFileList();

    const first = findIndexFile();

    if (first) {
      await openFile(first);
      await previewProject();
    }

    showMessage(
      "ZIP imported. Click Save Project to upload it to cloud."
    );

  } catch (error) {
    console.error("ZIP upload error:", error);

    alert("ZIP import failed: " + error.message);

  } finally {
    event.target.value = "";
  }
}

// ==========================================
// PROJECT RENAME
// ==========================================

async function renameProject() {
  const title = prompt(
    "openProjectModal():",
    currentProject?.title || ""
  );

  if (!title || !title.trim()) return;

  const { error } = await db
    .from("projects")
    .update({
      title: title.trim(),
      updated_at: new Date().toISOString()
    })
    .eq("id", currentProject.id)
    .eq("user_id", currentUser.id);

  if (error) {
    alert(error.message);
    return;
  }

  currentProject.title = title.trim();

  updateProjectInfo();

  showMessage("Project renamed.");
}

// ==========================================
// DELETE PROJECT
// ==========================================

async function deleteProject() {
  if (!confirm(
    "Are you sure you want to permanently delete this project?"
  )) return;

  try {
    const filePath = currentProject.file_path;

    const { error } = await db
      .from("projects")
      .delete()
      .eq("id", currentProject.id)
      .eq("user_id", currentUser.id);

    if (error) throw error;

    if (filePath) {
      const { error: storageError } = await db.storage
        .from("project-files")
        .remove([filePath]);

      if (storageError) {
        console.warn(storageError.message);
      }
    }

    alert("Project deleted.");

    location.href = "index.html";

  } catch (error) {
    alert("Delete failed: " + error.message);
  }
}

// ==========================================
// DATABASE FEATURES
// ==========================================

async function loadFeature(feature) {
  if (!currentUser || !currentProject) return;

  activeFeature = feature;

  const content = $("featureContent");
  const heading = $("featureTitle");

  if (!content || !heading) {
    showMessage("Feature HTML elements not found.");
    return;
  }

  if (feature === "stars") {
    heading.textContent = "Project Stars";
    await showStars(content);
    return;
  }

  if (feature === "notifications") {
    heading.textContent = "Notifications";
    await showNotifications(content);
    return;
  }

  if (feature === "profiles") {
    heading.textContent = "My Profile";
    await showProfile(content);
    return;
  }

  if (feature === "search") {
    heading.textContent = "Project Search";

    content.innerHTML = `
      <div class="feature-form">
        <input id="projectSearchInput"
          placeholder="Search project records...">

        <button id="projectSearchButton">
          Search
        </button>
      </div>

      <div id="projectSearchResults"></div>
    `;

    $("projectSearchButton").onclick =
      searchProjectRecords;

    return;
  }

  const config = featureTables[feature];

  if (!config) {
    heading.textContent = feature;
    content.innerHTML =
      "<p>This feature needs additional database setup.</p>";
    return;
  }

  heading.textContent = config.label;

  const fieldsHTML = config.fields.map(field => {
    if (field.type === "textarea") {
      return `
        <label>${escapeFeatureText(field.label)}</label>
        <textarea id="field_${field.key}"
          placeholder="${escapeFeatureText(field.label)}"></textarea>
      `;
    }

    if (field.type === "select") {
      return `
        <label>${escapeFeatureText(field.label)}</label>
        <select id="field_${field.key}">
          ${field.options.map(option => `
            <option value="${escapeFeatureText(option)}"
              ${option === field.default ? "selected" : ""}>
              ${escapeFeatureText(option)}
            </option>
          `).join("")}
        </select>
      `;
    }

    return `
      <label>${escapeFeatureText(field.label)}</label>
      <input id="field_${field.key}"
        placeholder="${escapeFeatureText(field.label)}"
        ${field.required ? "required" : ""}>
    `;
  }).join("");

  content.innerHTML = `
    <div class="feature-form">
      ${fieldsHTML}

      <button id="saveFeatureButton">
        Create ${escapeFeatureText(config.label)}
      </button>
    </div>

    <div id="featureRecords">
      Loading...
    </div>
  `;

  $("saveFeatureButton").onclick = () => {
    addFeature(feature);
  };

  await showFeatureRecords(feature);
}

// ==========================================
// ADD DATABASE RECORD
// ==========================================

async function addFeature(feature) {
  const config = featureTables[feature];

  if (!config || !currentUser || !currentProject) return;

  const record = {
    project_id: String(currentProject.id),
    user_id: currentUser.id
  };

  for (const field of config.fields) {
    const input = $("field_" + field.key);

    record[field.key] = input
      ? input.value.trim()
      : "";
  }

  const requiredMissing = config.fields.some(field =>
    field.required && !record[field.key]
  );

  if (requiredMissing) {
    alert("Please fill all required fields.");
    return;
  }

  const button = $("saveFeatureButton");

  if (button) button.disabled = true;

  try {
    const { error } = await db
      .from(config.table)
      .insert(record);

    if (error) throw error;

    for (const field of config.fields) {
      const input = $("field_" + field.key);

      if (input && input.tagName !== "SELECT") {
        input.value = "";
      }
    }

    await showFeatureRecords(feature);

    showMessage(config.label + " created successfully.");

  } catch (error) {
    alert("Database Error: " + error.message);

  } finally {
    if (button) button.disabled = false;
  }
}

// ==========================================
// SHOW DATABASE RECORDS
// ==========================================

async function showFeatureRecords(feature) {
  const config = featureTables[feature];
  const box = $("featureRecords");

  if (!config || !box) return;

  box.textContent = "Loading records...";

  const { data, error } = await db
    .from(config.table)
    .select("*")
    .eq("project_id", String(currentProject.id))
    .order("created_at", { ascending: false });

  if (error) {
    box.textContent = error.message;
    return;
  }

  if (!data || data.length === 0) {
    box.innerHTML = "<p>No records found.</p>";
    return;
  }

  box.innerHTML = data.map(item => {
    const title =
      item.title ||
      item.branch_name ||
      item.commit_message ||
      item.version ||
      "Record";

    return `
      <div class="feature-record">

        <h3>${escapeFeatureText(title)}</h3>

        ${
          item.description
            ? `<p>${escapeFeatureText(item.description)}</p>`
            : ""
        }

        ${
          item.status
            ? `<small>Status: ${escapeFeatureText(item.status)}</small>`
            : ""
        }

        <p>
          <small>
            ${item.created_at
              ? new Date(item.created_at).toLocaleString()
              : ""}
          </small>
        </p>

        ${
          item.user_id === currentUser.id
            ? `
              <button class="delete-feature"
                data-id="${item.id}"
                data-feature="${feature}">
                Delete
              </button>
            `
            : ""
        }

      </div>
    `;
  }).join("");

  box.querySelectorAll(".delete-feature").forEach(button => {
    button.onclick = () => {
      deleteFeature(
        button.dataset.id,
        button.dataset.feature
      );
    };
  });
}

// ==========================================
// DELETE DATABASE RECORD
// ==========================================

async function deleteFeature(id, feature) {
  if (!confirm("Delete this record?")) return;

  const config = featureTables[feature];

  if (!config) return;

  const { error } = await db
    .from(config.table)
    .delete()
    .eq("id", id)
    .eq("user_id", currentUser.id)
    .eq("project_id", String(currentProject.id));

  if (error) {
    alert("Delete failed: " + error.message);
    return;
  }

  await showFeatureRecords(feature);

  showMessage("Record deleted.");
}

// ==========================================
// PROJECT STARS
// ==========================================

async function showStars(content) {
  const { data, error } = await db
    .from("project_stars")
    .select("id,user_id")
    .eq("project_id", String(currentProject.id));

  if (error) {
    content.textContent = error.message;
    return;
  }

  const stars = data || [];

  const starred = stars.some(item =>
    item.user_id === currentUser.id
  );

  content.innerHTML = `
    <div class="feature-record">
      <h2>⭐ ${stars.length} Stars</h2>

      <p>
        ${starred
          ? "You have starred this project."
          : "Show your support for this project."}
      </p>

      <button id="toggleStarButton">
        ${starred ? "Remove Star" : "Give Star"}
      </button>
    </div>
  `;

  $("toggleStarButton").onclick = toggleProjectStar;
}

// ==========================================
// TOGGLE PROJECT STAR
// ==========================================

async function toggleProjectStar() {
  const { data, error } = await db
    .from("project_stars")
    .select("id")
    .eq("project_id", String(currentProject.id))
    .eq("user_id", currentUser.id)
    .maybeSingle();

  if (error) {
    alert(error.message);
    return;
  }

  if (data) {
    const result = await db
      .from("project_stars")
      .delete()
      .eq("id", data.id)
      .eq("user_id", currentUser.id);

    if (result.error) {
      alert(result.error.message);
      return;
    }

  } else {
    const result = await db
      .from("project_stars")
      .insert({
        project_id: String(currentProject.id),
        user_id: currentUser.id
      });

    if (result.error) {
      alert(result.error.message);
      return;
    }
  }

  await showStars($("featureContent"));
}

// ==========================================
// NOTIFICATIONS
// ==========================================

async function showNotifications(content) {
  const { data, error } = await db
    .from("notifications")
    .select("*")
    .eq("user_id", currentUser.id)
    .order("created_at", { ascending: false });

  if (error) {
    content.textContent = error.message;
    return;
  }

  const notifications = data || [];

  content.innerHTML = notifications.map(item => `
    <div class="feature-record">

      <h3>${escapeFeatureText(item.title)}</h3>

      <p>${escapeFeatureText(item.message)}</p>

      <small>
        ${item.is_read ? "Read" : "Unread"}
      </small>

      ${
        !item.is_read
          ? `<button class="mark-notification"
              data-id="${item.id}">
              Mark as Read
            </button>`
          : ""
      }

    </div>
  `).join("") || "<p>No notifications.</p>";

  content.querySelectorAll(".mark-notification").forEach(button => {
    button.onclick = async () => {
      const { error } = await db
        .from("notifications")
        .update({ is_read: true })
        .eq("id", button.dataset.id)
        .eq("user_id", currentUser.id);

      if (error) {
        alert(error.message);
        return;
      }

      await showNotifications(content);
    };
  });
}

// ==========================================
// USER PROFILE
// ==========================================

async function showProfile(content) {
  const { data, error } = await db
    .from("profiles")
    .select("*")
    .eq("id", currentUser.id)
    .maybeSingle();

  if (error) {
    content.textContent = error.message;
    return;
  }

  const profile = data || {};

  content.innerHTML = `
    <div class="feature-record">

      <h2>
        ${escapeFeatureText(
          profile.full_name ||
          currentUser.user_metadata?.full_name ||
          currentUser.email
        )}
      </h2>

      <p>Email: ${escapeFeatureText(currentUser.email)}</p>

      <p>
        Username:
        ${escapeFeatureText(profile.username || "Not set")}
      </p>

      <p>
        Plan:
        ${escapeFeatureText(profile.plan || "Free")}
      </p>

      <p>
        Plan expires:
        ${profile.plan_expires_at
          ? escapeFeatureText(
              new Date(profile.plan_expires_at).toLocaleDateString()
            )
          : "Not set"}
      </p>

    </div>
  `;
}

// ==========================================
// PROJECT SEARCH
// ==========================================

async function searchProjectRecords() {
  const input = $("projectSearchInput");
  const results = $("projectSearchResults");

  if (!input || !results) return;

  const query = input.value.trim();

  if (!query) {
    results.textContent = "Enter something to search.";
    return;
  }

  results.textContent = "Searching...";

  let output = "";

  for (const [feature, config] of Object.entries(featureTables)) {

    const searchableFields = config.fields.filter(field =>
      field.type === "text" || field.type === "textarea"
    );

    for (const field of searchableFields) {

      const { data, error } = await db
        .from(config.table)
        .select("*")
        .eq("project_id", String(currentProject.id))
        .ilike(field.key, `%${query}%`);

      if (error) {
        results.textContent = error.message;
        return;
      }

      output += (data || []).map(item => `
        <div class="feature-record">
          <h3>
            ${escapeFeatureText(
              item.title ||
              item.branch_name ||
              item.commit_message ||
              item.version
            )}
          </h3>

          <small>
            ${escapeFeatureText(feature)}
          </small>
        </div>
      `).join("");
    }
  }

  results.innerHTML =
    output || "<p>No results found.</p>";
}

// ==========================================
// BUTTON EVENTS
// ==========================================

function bindFeatureButtons() {
  document.querySelectorAll("[data-feature]").forEach(button => {

    button.addEventListener("click", () => {
      loadFeature(button.dataset.feature);
    });

  });
}

// ==========================================
// LEXVORA PLATFORM - ALL BUTTON FIX
// ==========================================

function bindEvents() {

    // NEW FILE
    const newFileBtn =
        $("newFileBtn") || $("newFileButton");

    if (newFileBtn) {
        newFileBtn.onclick = createNewFile;
    }

    // NEW FOLDER
    const newFolderBtn =
        $("newFolderBtn") || $("newFolderButton");

    if (newFolderBtn) {
        newFolderBtn.onclick = createNewFolder;
    }

    // UPLOAD FILE / ZIP
    const uploadBtn =
        $("uploadBtn") || $("uploadButton");

    const zipInput =
        $("zipInput") || $("projectZipInput");

    if (uploadBtn && zipInput) {
        uploadBtn.onclick = () => zipInput.click();
        zipInput.onchange = uploadProjectZip;
    }

    // DOWNLOAD FILE / ZIP
    const downloadBtn =
        $("downloadZipBtn") || $("downloadProjectButton");

    if (downloadBtn) {
        downloadBtn.onclick = downloadProject;
    }

    // PREVIEW WEBSITE
    const previewBtn =
        $("previewBtn") || $("previewButton");

    if (previewBtn) {
        previewBtn.onclick = previewProject;
    }

    // DELETE WEBSITE
    const deleteBtn =
        $("deleteBtn") || $("deleteProjectButton");

    if (deleteBtn) {
        deleteBtn.onclick = deleteProject;
    }

    // RENAME PROJECT
    const renameBtn = $("renameProjectButton");

    if (renameBtn) {
        renameBtn.onclick = renameProject;
    }

    // DELETE SELECTED FILE
    const deleteFileBtn = $("deleteFileBtn");

    if (deleteFileBtn) {
        deleteFileBtn.onclick = deleteSelectedFile;
    }

    // SAVE FILE
    const saveFileBtn =
        $("saveFileBtn") || $("saveFileButton");

    if (saveFileBtn) {
        saveFileBtn.onclick = saveCurrentFile;
    }

    // SAVE PROJECT
    const saveProjectBtn = $("saveProjectButton");

    if (saveProjectBtn) {
        saveProjectBtn.onclick = saveProject;
    }

    console.log("LEXVORA: All buttons initialized.");
}

// ==========================================
// GLOBAL BUTTON FUNCTIONS
// ==========================================

window.createNewFile = createNewFile;
window.createNewFolder = createNewFolder;
window.uploadProjectZip = uploadProjectZip;
window.downloadProject = downloadProject;
window.previewProject = previewProject;
window.deleteProject = deleteProject;
window.deleteSelectedFile = deleteSelectedFile;
window.saveCurrentFile = saveCurrentFile;
window.saveProject = saveProject;
window.renameProject = renameProject;
// ==========================================
// LEXVORA BOTTOM INFO CARDS
// ==========================================

function openFastEditor() {
  const editor = document.getElementById("editorSection");

  if (editor) {
    editor.scrollIntoView({ behavior: "smooth" });
    document.getElementById("codeEditor")?.focus();
  } else {
    alert("Code Editor not found!");
  }
}

function openCloudStorage() {
  const upload = document.getElementById("zipInput");

  if (upload) {
    upload.click();
  } else {
    alert("ZIP Upload option not found!");
  }
}

async function checkSystemStatus() {
  const status = document.getElementById("systemCardStatus");

  if (!status) return;

  status.textContent = "Checking...";

  try {
    const client = window.supabase.createClient(
      window.SUPABASE_URL,
      window.SUPABASE_KEY
    );

    const { data, error } = await client.auth.getUser();

    if (error) throw error;

    if (!data.user) {
      status.textContent = "Login Required";
      return;
    }

    const { error: storageError } = await client.storage
      .from("project-files")
      .list(data.user.id, { limit: 1 });

    if (storageError) throw storageError;

    status.textContent = "✓ System Online";

  } catch (error) {
    console.error(error);
    status.textContent = "⚠ Connection Error";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  checkSystemStatus();
});
// ==========================================
// PAGE START
// ==========================================

if (document.readyState === "loading") {

  document.addEventListener(
    "DOMContentLoaded",
    initializeProject,
    { once: true }
  );

} else {

  initializeProject();

}
