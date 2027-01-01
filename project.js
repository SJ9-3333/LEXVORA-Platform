// ==================================================
// LEXVORA PLATFORM
// COMPLETE PROJECT WORKSPACE - project.js
// ==================================================

"use strict";

// ==================================================
// 1. SUPABASE CONFIGURATION
// ==================================================

if (!window.supabase) {
  alert("Supabase library not loaded. Check project.html");
  throw new Error("Supabase library missing");
}

if (!window.SUPABASE_URL || !window.SUPABASE_KEY) {
  alert("Please add Supabase URL and Publishable Key in project.html");
  throw new Error("Supabase configuration missing");
}

const db = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_KEY
);

const BUCKET = "project-files";

// ==================================================
// 2. GLOBAL VARIABLES
// ==================================================

let currentUser = null;
let currentProject = null;

let zipFiles = {};
let blobUrls = {};

let editor = null;
let selectedFile = null;

let previewPath = "index.html";
let isInitialized = false;

// ==================================================
// 3. HTML ELEMENT HELPER
// ==================================================

function $(id) {
  return document.getElementById(id);
}

function showMessage(message) {
  alert(message);
}

function setStatus(message) {
  const el = $("fileManagerStatus");

  if (el) {
    el.textContent = message;
  }
}

function setEditorStatus(message) {
  const el = $("editorStatus");

  if (el) {
    el.textContent = message;
  }
}

// ==================================================
// 4. PATH HELPERS
// ==================================================

function normalizePath(path) {
  return String(path || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .trim();
}

function getFileName(path) {
  return normalizePath(path).split("/").pop();
}

function getMimeType(path) {
  const ext = getFileName(path).split(".").pop().toLowerCase();

  const types = {
    html: "text/html",
    htm: "text/html",
    css: "text/css",
    js: "text/javascript",
    json: "application/json",
    txt: "text/plain",
    md: "text/markdown",
    xml: "application/xml",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    ico: "image/x-icon",
    pdf: "application/pdf",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    wav: "audio/wav",
    webm: "video/webm"
  };

  return types[ext] || "application/octet-stream";
}

function isTextFile(path) {
  return /\.(html?|css|js|json|txt|md|xml|svg|csv|yml|yaml|php|py|sql)$/i.test(path);
}

// ==================================================
// 5. CLEAR OLD BLOB URLS
// ==================================================

function clearBlobUrls() {
  Object.values(blobUrls).forEach(url => {
    URL.revokeObjectURL(url);
  });

  blobUrls = {};
}

// ==================================================
// 6. CREATE STARTER WORKSPACE
// ==================================================

function createStarterWorkspace() {

  zipFiles = {};

  zipFiles["index.html"] = {
    dir: false,
    content: `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>My Project</title>
<style>
body {
  font-family: Arial, sans-serif;
  background: #080d1e;
  color: white;
  text-align: center;
  padding: 60px 20px;
}
h1 {
  color: #7138ff;
}
</style>
</head>
<body>
<h1>Welcome to My Project</h1>
<p>Start editing your website in LEXVORA Platform.</p>
</body>
</html>`
  };

  selectedFile = "index.html";

  renderFileList();
  openFile("index.html");

  setStatus("New workspace created.");
}

// ==================================================
// 7. LOAD PROJECT
// ==================================================

async function loadProject() {

  const params = new URLSearchParams(window.location.search);
  const projectId = params.get("id");

  if (!projectId) {
    showMessage("Project ID missing in URL.");
    return false;
  }

  const { data, error } = await db
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .eq("user_id", currentUser.id)
    .single();

  if (error || !data) {
    console.error(error);
    showMessage("Project not found or access denied.");
    return false;
  }

  currentProject = data;

  updateProjectInfo();

  if (currentProject.file_path) {
    const loaded = await extractZip();

    if (!loaded) {
      createStarterWorkspace();
    }
  } else {
    createStarterWorkspace();
  }

  return true;
}

// ==================================================
// 8. PROJECT INFORMATION
// ==================================================

function updateProjectInfo() {

  if (!currentProject) return;

  if ($("projectTitle")) {
    $("projectTitle").textContent = currentProject.title || "Untitled Project";
  }

  if ($("projectDescription")) {
    $("projectDescription").textContent =
      currentProject.description || "No description";
  }

  if ($("ownerName")) {
    $("ownerName").textContent =
      currentUser.user_metadata?.full_name ||
      currentUser.email ||
      "User";
  }

  if ($("projectDate")) {
    $("projectDate").textContent =
      currentProject.created_at
        ? new Date(currentProject.created_at).toLocaleDateString()
        : "";
  }
}

// ==================================================
// 9. DOWNLOAD AND EXTRACT ZIP
// ==================================================

async function extractZip() {

  try {

    setStatus("Loading project files...");

    const { data, error } = await db.storage
      .from(BUCKET)
      .download(currentProject.file_path);

    if (error || !data) {
      console.error(error);
      setStatus("Could not download project ZIP.");
      return false;
    }

    const zip = await JSZip.loadAsync(data);

    zipFiles = {};

    for (const [path, file] of Object.entries(zip.files)) {

      if (file.dir) {

        zipFiles[normalizePath(path)] = {
          dir: true,
          content: ""
        };

      } else {

        const normalized = normalizePath(path);

        if (isTextFile(normalized)) {

          zipFiles[normalized] = {
            dir: false,
            content: await file.async("string")
          };

        } else {

          zipFiles[normalized] = {
            dir: false,
            content: await file.async("uint8array")
          };

        }
      }
    }

    if (!zipFiles["index.html"]) {
      zipFiles["index.html"] = {
        dir: false,
        content: ""
      };
    }

    renderFileList();
    openFile("index.html");

    setStatus("Project files loaded successfully.");

    return true;

  } catch (error) {

    console.error("ZIP extraction error:", error);
    setStatus("ZIP extraction failed.");

    return false;
  }
}

// ==================================================
// 10. RENDER FILE MANAGER
// ==================================================

function renderFileList() {

  const list = $("fileManagerList");
  const oldList = $("fileList");

  const paths = Object.keys(zipFiles).sort();

  if (list) {

    list.innerHTML = "";

    paths.forEach(path => {

      const file = zipFiles[path];

      const item = document.createElement("div");

      item.className = "file-item";

      item.style.padding = "8px";
      item.style.cursor = "pointer";

      item.style.color =
        selectedFile === path ? "#13d6a0" : "inherit";

      item.textContent =
        (file.dir ? "📁 " : "📄 ") + path;

      item.onclick = () => {

        if (file.dir) return;

        openFile(path);

      };

      list.appendChild(item);

    });
  }

  if (oldList) {

    oldList.innerHTML = "";

    paths.forEach(path => {

      const file = zipFiles[path];

      const item = document.createElement("div");

      item.textContent =
        (file.dir ? "📁 " : "📄 ") + path;

      item.style.cursor = "pointer";
      item.style.padding = "5px";

      item.onclick = () => {
        if (!file.dir) openFile(path);
      };

      oldList.appendChild(item);

    });
  }
}

// ==================================================
// 11. INITIALIZE CODE EDITOR
// ==================================================

function initializeEditor() {

  const textarea = $("codeEditor");

  if (!textarea) return;

  if (window.CodeMirror) {

    editor = CodeMirror.fromTextArea(textarea, {
      lineNumbers: true,
      mode: "htmlmixed",
      theme: "dracula",
      lineWrapping: true,
      autoCloseTags: true,
      autoCloseBrackets: true
    });

  } else {

    editor = {
      getValue: () => textarea.value,
      setValue: value => {
        textarea.value = value;
      },
      refresh: () => {}
    };

  }
}

// ==================================================
// 12. OPEN FILE
// ==================================================

function openFile(path) {

  path = normalizePath(path);

  const file = zipFiles[path];

  if (!file || file.dir) return;

  selectedFile = path;

  const filename = $("editorFileName");

  if (filename) {
    filename.textContent = path;
  }

  if (isTextFile(path)) {

    const content = String(file.content || "");

    if (editor) {
      editor.setValue(content);
      editor.refresh();
    } else if ($("codeEditor")) {
      $("codeEditor").value = content;
    }

    setEditorStatus("File ready to edit.");

  } else {

    const message = "Binary file — preview/download only";

    if (editor) {
      editor.setValue(message);
    } else if ($("codeEditor")) {
      $("codeEditor").value = message;
    }

    setEditorStatus("Binary file. Text editing unavailable.");

  }

  renderFileList();
}

// ==================================================
// 13. SYNC EDITOR
// ==================================================

function syncEditor() {

  if (!selectedFile || !zipFiles[selectedFile]) return;

  if (!isTextFile(selectedFile)) return;

  const content = editor
    ? editor.getValue()
    : $("codeEditor")?.value || "";

  zipFiles[selectedFile].content = content;
}

// ==================================================
// 14. CREATE NEW FILE
// ==================================================

function createNewFile() {

  const path = prompt(
    "Enter new file path:",
    "new-file.html"
  );

  if (!path) return;

  const cleanPath = normalizePath(path);

  if (!cleanPath || cleanPath.endsWith("/")) {
    showMessage("Please enter a valid file name.");
    return;
  }

  if (zipFiles[cleanPath]) {
    showMessage("File already exists.");
    return;
  }

  zipFiles[cleanPath] = {
    dir: false,
    content: ""
  };

  openFile(cleanPath);
  renderFileList();

  setStatus("New file created.");
}

// ==================================================
// 15. CREATE NEW FOLDER
// ==================================================

function createNewFolder() {

  const path = prompt(
    "Enter new folder path:",
    "new-folder"
  );

  if (!path) return;

  const cleanPath = normalizePath(path).replace(/\/+$/, "");

  if (!cleanPath) return;

  if (zipFiles[cleanPath]) {
    showMessage("Folder already exists.");
    return;
  }

  zipFiles[cleanPath] = {
    dir: true,
    content: ""
  };

  renderFileList();

  setStatus("New folder created.");
}

// ==================================================
// 16. RENAME FILE
// ==================================================

function renameSelectedFile() {

  if (!selectedFile || !zipFiles[selectedFile]) {
    showMessage("Please select a file first.");
    return;
  }

  const newPath = prompt(
    "Enter new file path:",
    selectedFile
  );

  if (!newPath) return;

  const cleanPath = normalizePath(newPath);

  if (!cleanPath || zipFiles[cleanPath]) {
    showMessage("Invalid path or file already exists.");
    return;
  }

  zipFiles[cleanPath] = zipFiles[selectedFile];

  delete zipFiles[selectedFile];

  selectedFile = cleanPath;

  renderFileList();
  openFile(cleanPath);

  setStatus("File renamed.");
}

// ==================================================
// 17. DELETE FILE
// ==================================================

function deleteSelectedFile() {

  if (!selectedFile || !zipFiles[selectedFile]) {
    showMessage("Please select a file first.");
    return;
  }

  if (!confirm("Delete " + selectedFile + "?")) return;

  delete zipFiles[selectedFile];

  selectedFile = null;

  renderFileList();

  if (zipFiles["index.html"]) {
    openFile("index.html");
  } else {
    if (editor) editor.setValue("");
    if ($("codeEditor")) $("codeEditor").value = "";
    clearPreview();
  }

  setStatus("File deleted.");
}

// ==================================================
// 18. UPLOAD ZIP
// ==================================================

async function uploadProjectZip(event) {

  const file = event.target.files?.[0];

  if (!file) return;

  if (!file.name.toLowerCase().endsWith(".zip")) {
    showMessage("Please select a ZIP file.");
    event.target.value = "";
    return;
  }

  try {

    const zip = await JSZip.loadAsync(file);

    syncEditor();
    zipFiles = {};

    for (const [path, entry] of Object.entries(zip.files)) {

      const normalized = normalizePath(path);

      if (entry.dir) {

        zipFiles[normalized] = {
          dir: true,
          content: ""
        };

      } else if (isTextFile(normalized)) {

        zipFiles[normalized] = {
          dir: false,
          content: await entry.async("string")
        };

      } else {

        zipFiles[normalized] = {
          dir: false,
          content: await entry.async("uint8array")
        };

      }
    }

    if (!zipFiles["index.html"]) {
      zipFiles["index.html"] = {
        dir: false,
        content: ""
      };
    }

    selectedFile = "index.html";

    renderFileList();
    openFile("index.html");

    setStatus("ZIP imported. Save Project to Cloud to store it.");

  } catch (error) {

    console.error(error);
    showMessage("ZIP upload failed.");

  }

  event.target.value = "";
}

// ==================================================
// 19. CREATE ZIP
// ==================================================

async function createProjectZip() {

  syncEditor();

  const zip = new JSZip();

  for (const [path, file] of Object.entries(zipFiles)) {

    if (file.dir) {

      zip.folder(path);

    } else {

      zip.file(path, file.content);

    }
  }

  return await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: {
      level: 6
    }
  });
}

// ==================================================
// 20. DOWNLOAD PROJECT ZIP
// ==================================================

async function downloadProject() {

  try {

    const blob = await createProjectZip();

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download =
      (currentProject?.title || "LEXVORA-Project") + ".zip";

    document.body.appendChild(link);

    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);

    setStatus("ZIP downloaded.");

  } catch (error) {

    console.error(error);
    showMessage("Download failed.");

  }
}

// ==================================================
// 21. SAVE PROJECT TO CLOUD
// ==================================================

async function saveProject() {

  if (!currentUser || !currentProject) {
    showMessage("Project not loaded.");
    return;
  }

  try {

    setStatus("Saving project to cloud...");

    const blob = await createProjectZip();

    const fileName =
      Date.now() + "-updated.zip";

    const filePath =
      currentUser.id + "/" +
      currentProject.id + "/" +
      fileName;

    const { error: uploadError } = await db.storage
      .from(BUCKET)
      .upload(filePath, blob, {
        contentType: "application/zip",
        upsert: false
      });

    if (uploadError) {
      throw uploadError;
    }

    const { data, error: updateError } = await db
      .from("projects")
      .update({
        file_path: filePath,
        file_name: fileName,
        file_size: blob.size,
        updated_at: new Date().toISOString()
      })
      .eq("id", currentProject.id)
      .eq("user_id", currentUser.id)
      .select("id");

    if (updateError || !data || data.length === 0) {

      await db.storage.from(BUCKET).remove([filePath]);

      throw updateError || new Error("Project record was not updated.");

    }

    const oldPath = currentProject.file_path;

    currentProject.file_path = filePath;
    currentProject.file_name = fileName;
    currentProject.file_size = blob.size;

    if (oldPath && oldPath !== filePath) {

      const { error: removeError } = await db.storage
        .from(BUCKET)
        .remove([oldPath]);

      if (removeError) {
        console.warn("Old ZIP could not be removed:", removeError);
      }

    }

    setStatus("Project saved to cloud successfully.");

    showMessage("Project saved successfully!");

  } catch (error) {

    console.error("Save project error:", error);

    setStatus("Cloud save failed.");

    showMessage(
      "Cloud save failed: " + (error.message || "Unknown error")
    );

  }
}

// ==================================================
// 22. SAVE CURRENT FILE
// ==================================================

function saveCurrentFile() {

  if (!selectedFile) {
    showMessage("Please select a file.");
    return;
  }

  syncEditor();

  setEditorStatus("Changes saved in workspace.");

  setStatus("Click Save Project to Cloud to permanently save.");

  renderFileList();
}

// ==================================================
// 23. GET FILE BLOB URL
// ==================================================

function getPreviewUrl(path) {

  path = normalizePath(path);

  const file = zipFiles[path];

  if (!file || file.dir) return "";

  if (blobUrls[path]) {
    return blobUrls[path];
  }

  const blob = new Blob(
    [file.content],
    { type: getMimeType(path) }
  );

  const url = URL.createObjectURL(blob);

  blobUrls[path] = url;

  return url;
}

// ==================================================
// 24. FIND MAIN HTML FILE
// ==================================================

function findIndexFile() {
  syncEditor();

  const files = Object.keys(zipFiles).filter(path => {
    const file = zipFiles[path];

    return file &&
      !file.dir &&
      /^(.+\/)?index\.html$/i.test(path) &&
      String(file.content || "").trim().length > 0;
  });

  if (!files.length) return null;

  const priorities = [
    "index.html",
    "public/index.html",
    "dist/index.html",
    "build/index.html"
  ];

  for (const priority of priorities) {
    const found = files.find(
      path => path.toLowerCase() === priority
    );

    if (found) return found;
  }

  return files.sort(
    (a, b) => a.split("/").length - b.split("/").length
  )[0];
}


// ==================================================
// 25. RESOLVE FILE PATH
// ==================================================

function resolveZipPath(source, basePath) {
  if (!source) return null;

  source = String(source).trim();

  if (
    /^(https?:|data:|blob:|\/\/|mailto:|tel:|javascript:|#)/i.test(source)
  ) {
    return null;
  }

  source = source.split("#")[0].split("?")[0];

  try {
    source = decodeURIComponent(source);
  } catch (e) {}

  const baseFolder = basePath.includes("/")
    ? basePath.substring(0, basePath.lastIndexOf("/") + 1)
    : "";

  const combined = source.startsWith("/")
    ? source.substring(1)
    : baseFolder + source;

  const parts = [];

  combined.split("/").forEach(part => {
    if (!part || part === ".") return;

    if (part === "..") {
      parts.pop();
    } else {
      parts.push(part);
    }
  });

  const resolved = parts.join("/");

  return zipFiles[resolved] ? resolved : null;
}


// ==================================================
// 26. BUILD PREVIEW HTML
// ==================================================

function buildPreviewHTML() {
  syncEditor();

  const indexPath = findIndexFile();

  if (!indexPath) {
    showMessage(
      "ZIP में कोई valid, non-empty index.html नहीं मिली।",
      "error"
    );
    return null;
  }

  const file = zipFiles[indexPath];

  let html = String(file.content || "");

  if (!html.trim()) {
    showMessage("HTML file खाली है।", "error");
    return null;
  }

  function replaceAttribute(tag, attribute) {
    const regex = new RegExp(
      "(" + attribute + "\\s*=\\s*)([\"'])(.*?)\\2",
      "gi"
    );

    return tag.replace(regex, (match, prefix, quote, value) => {
      const resolved = resolveZipPath(value, indexPath);

      if (!resolved) return match;

      const url = getPreviewUrl(resolved);

      return prefix + quote + url + quote;
    });
  }

  html = html.replace(
    /<(?:img|script|source|video|audio|iframe)[^>]*>/gi,
    tag => {
      tag = replaceAttribute(tag, "src");
      tag = replaceAttribute(tag, "poster");
      return tag;
    }
  );

  html = html.replace(
    /<link\b[^>]*>/gi,
    tag => replaceAttribute(tag, "href")
  );

  html = html.replace(
    /url\(\s*(['"]?)(.*?)\1\s*\)/gi,
    (match, quote, value) => {
      const resolved = resolveZipPath(value, indexPath);

      if (!resolved) return match;

      return "url('" + getPreviewUrl(resolved) + "')";
    }
  );

  return html;
}


// ==================================================
// 27. PREVIEW PROJECT
// ==================================================

function previewProject() {
  const frame = $("previewFrame");

  if (!frame) {
    showMessage("Preview frame नहीं मिला।", "error");
    return;
  }

  clearBlobUrls();

  const html = buildPreviewHTML();

  if (!html) return;

  frame.removeAttribute("src");
  frame.srcdoc = html;

  showMessage("Website preview तैयार है।", "success");
}

// ==================================================
// 28. CLEAR PREVIEW
// ==================================================

function clearPreview() {

  const frame = $("previewFrame");

  if (frame) {
    frame.srcdoc = "";
  }

}

// ==================================================
// 29. PREVIEW SELECTED FILE
// ==================================================

function previewSelectedFile() {

  if (!selectedFile) {
    showMessage("Select a file first.");
    return;
  }

  const url = getPreviewUrl(selectedFile);

  if (!url) {
    showMessage("File preview unavailable.");
    return;
  }

  window.open(url, "_blank");

}

// ==================================================
// 30. RENAME PROJECT
// ==================================================

async function renameProject() {

  if (!currentProject) return;

  const title = prompt(
    "Enter new project name:",
    currentProject.title || ""
  );

  if (!title || !title.trim()) return;

  const { data, error } = await db
    .from("projects")
    .update({
      title: title.trim()
    })
    .eq("id", currentProject.id)
    .eq("user_id", currentUser.id)
    .select("id");

  if (error || !data || data.length === 0) {

    console.error(error);
    showMessage("Project rename failed.");

    return;
  }

  currentProject.title = title.trim();

  updateProjectInfo();

  showMessage("Project renamed successfully.");

}

// ==================================================
// 31. DELETE PROJECT
// ==================================================

async function deleteProject() {

  if (!currentProject) return;

  if (!confirm("Are you sure you want to delete this project?")) {
    return;
  }

  try {

    if (currentProject.file_path) {

      const { error: storageError } = await db.storage
        .from(BUCKET)
        .remove([currentProject.file_path]);

      if (storageError) {
        throw storageError;
      }

    }

    const { error } = await db
      .from("projects")
      .delete()
      .eq("id", currentProject.id)
      .eq("user_id", currentUser.id);

    if (error) throw error;

    showMessage("Project deleted.");

    window.location.href = "index.html";

  } catch (error) {

    console.error(error);

    showMessage("Project delete failed: " + error.message);

  }
}

// ==================================================
// 32. FEATURE TABLE CONFIGURATION
// ==================================================

const featureTables = {

  stars: {
    table: "project_stars",
    title: "Stars",
    fields: []
  },

  issues: {
    table: "project_issues",
    title: "Issues",
    fields: [
      { key: "title", label: "Issue Title" },
      { key: "description", label: "Description" },
      { key: "status", label: "Status" }
    ]
  },

  pulls: {
    table: "pull_requests",
    title: "Pull Requests",
    fields: [
      { key: "title", label: "Pull Request Title" },
      { key: "description", label: "Description" },
      { key: "status", label: "Status" }
    ]
  },

  branches: {
    table: "project_branches",
    title: "Branches",
    fields: [
      { key: "branch_name", label: "Branch Name" }
    ]
  },

  commits: {
    table: "project_commits",
    title: "Commits",
    fields: [
      { key: "commit_message", label: "Commit Message" }
    ]
  },

  releases: {
    table: "project_releases",
    title: "Releases",
    fields: [
      { key: "version", label: "Version" },
      { key: "description", label: "Description" }
    ]
  },

  notifications: {
    table: "notifications",
    title: "Notifications",
    fields: [
      { key: "title", label: "Title" },
      { key: "message", label: "Message" }
    ]
  },

  profiles: {
    table: "profiles",
    title: "Profiles",
    fields: []
  }

};

// ==================================================
// 33. BIND FEATURE BUTTONS
// ==================================================

function bindFeatureButtons() {

  document.querySelectorAll("[data-feature]").forEach(button => {

    button.addEventListener("click", () => {

      const feature = button.dataset.feature;

      showFeature(feature);

    });

  });

}

// ==================================================
// 34. SHOW FEATURE
// ==================================================

async function showFeature(feature) {

  const config = featureTables[feature];

  const panel = $("featurePanel");
  const title = $("featureTitle");
  const content = $("featureContent");

  if (!panel || !title || !content) return;

  panel.style.display = "block";

  if (!config) {

    title.textContent = feature;

    content.textContent =
      "This feature needs additional database setup.";

    return;
  }

  title.textContent = config.title;

  content.innerHTML = "";

  if (config.fields.length > 0) {

    config.fields.forEach(field => {

      const label = document.createElement("label");

      label.textContent = field.label;

      const input = document.createElement("input");

      input.id = "field_" + field.key;
      input.placeholder = field.label;

      input.style.display = "block";
      input.style.width = "100%";
      input.style.marginBottom = "10px";

      content.appendChild(label);
      content.appendChild(input);

    });

    const addButton = document.createElement("button");

    addButton.textContent = "Add " + config.title;

    addButton.onclick = () => addFeature(feature);

    content.appendChild(addButton);

  }

  await loadFeatureRecords(feature);

}

// ==================================================
// 35. ADD FEATURE RECORD
// ==================================================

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

  const { error } = await db
    .from(config.table)
    .insert(record);

  if (error) {

    console.error(error);

    showMessage("Could not add record: " + error.message);

    return;
  }

  showMessage("Added successfully.");

  await loadFeatureRecords(feature);

}

// ==================================================
// 36. LOAD FEATURE RECORDS
// ==================================================

async function loadFeatureRecords(feature) {

  const config = featureTables[feature];

  const content = $("featureContent");

  if (!config || !content) return;

  let query = db
    .from(config.table)
    .select("*");

  if (config.table !== "profiles") {

    query = query.eq(
      "project_id",
      String(currentProject.id)
    );

  }

  const { data, error } = await query;

  if (error) {

    console.error(error);

    const message = document.createElement("p");

    message.textContent = "Could not load records: " + error.message;

    content.appendChild(message);

    return;
  }

  const container = document.createElement("div");

  container.style.marginTop = "15px";

  (data || []).forEach(record => {

    const item = document.createElement("div");

    item.style.padding = "10px";
    item.style.marginBottom = "8px";
    item.style.border = "1px solid #26345f";
    item.style.borderRadius = "8px";

    const values = Object.entries(record)
      .filter(([key]) =>
        !["id", "user_id", "project_id"].includes(key)
      )
      .map(([key, value]) => key + ": " + (value ?? ""))
      .join(" | ");

    item.textContent = values || "Record";

    container.appendChild(item);

  });

  content.appendChild(container);

}

// ==================================================
// 37. BIND ALL BUTTONS
// ==================================================

function bindEvents() {

  if ($("newFileBtn")) {
    $("newFileBtn").onclick = createNewFile;
  }

  if ($("newFolderBtn")) {
    $("newFolderBtn").onclick = createNewFolder;
  }

  if ($("renameFileBtn")) {
    $("renameFileBtn").onclick = renameSelectedFile;
  }

  if ($("deleteFileBtn")) {
    $("deleteFileBtn").onclick = deleteSelectedFile;
  }

  if ($("uploadBtn") && $("zipInput")) {

    $("uploadBtn").onclick = () => {
      $("zipInput").click();
    };

    $("zipInput").onchange = uploadProjectZip;

  }

  if ($("downloadZipBtn")) {
    $("downloadZipBtn").onclick = downloadProject;
  }

  if ($("previewBtn")) {
    $("previewBtn").onclick = previewProject;
  }

  if ($("refreshPreviewBtn")) {
    $("refreshPreviewBtn").onclick = previewProject;
  }

  if ($("renameBtn")) {
    $("renameBtn").onclick = renameProject;
  }

  if ($("deleteBtn")) {
    $("deleteBtn").onclick = deleteProject;
  }

  if ($("saveCodeBtn")) {
    $("saveCodeBtn").onclick = saveCurrentFile;
  }

  if ($("saveProjectBtn")) {
    $("saveProjectBtn").onclick = saveProject;
  }

  console.log("LEXVORA: All available buttons connected.");

}

// ==================================================
// 38. INITIALIZE PROJECT
// ==================================================

async function initializeProject() {

  if (isInitialized) return;

  isInitialized = true;

  try {

    setStatus("Connecting to LEXVORA...");

    const {
      data: { session },
      error
    } = await db.auth.getSession();

    if (error) throw error;

    if (!session) {

      window.location.href = "auth.html";
      return;

    }

    currentUser = session.user;

    initializeEditor();

    const loaded = await loadProject();

    if (!loaded) return;

    bindEvents();

    bindFeatureButtons();

    if (editor) {
      editor.refresh();
    }

    previewProject();

    setStatus("LEXVORA workspace ready.");

  } catch (error) {

    console.error("Initialization error:", error);

    setStatus("Workspace initialization failed.");

    showMessage(
      "Workspace error: " + error.message
    );

  }

}

// ==================================================
// 39. START APPLICATION
// ==================================================

if (document.readyState === "loading") {

  document.addEventListener(
    "DOMContentLoaded",
    initializeProject
  );

} else {

  initializeProject();

}

// ==================================================
// END OF LEXVORA PLATFORM PROJECT.JS
// ==================================================
