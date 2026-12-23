const db = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_KEY
);

let currentUser = null;
let currentProject = null;

const projectId = new URLSearchParams(window.location.search).get("id");

const $ = (id) => document.getElementById(id);

function showMessage(message) {
  alert(message);
}

async function checkLogin() {
  const { data, error } = await db.auth.getUser();

  if (error || !data.user) {
    window.location.href = "auth.html";
    return false;
  }

  currentUser = data.user;
  return true;
}

async function loadProject() {
  if (!projectId) {
    showMessage("Project ID is missing.");
    window.location.href = "index.html";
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
    window.location.href = "index.html";
    return;
  }

  currentProject = data;
  displayProject();
}

function displayProject() {
  if ($("projectTitle")) {
    $("projectTitle").textContent = currentProject.title;
  }

  if ($("projectDescription")) {
    $("projectDescription").textContent =
      currentProject.description || "No description added.";
  }

  if ($("ownerName")) {
    $("ownerName").textContent =
      currentUser.user_metadata?.full_name ||
      currentUser.email;
  }

  if ($("projectDate")) {
    $("projectDate").textContent =
      new Date(currentProject.created_at).toLocaleDateString();
  }

  displayFile();
}

function displayFile() {
  const fileList = $("fileList");
  if (!fileList) return;

  fileList.innerHTML = "";

  if (!currentProject.file_path) {
    fileList.textContent = "No ZIP file uploaded yet.";
    return;
  }

  const fileBox = document.createElement("div");
  fileBox.style.padding = "15px";
  fileBox.style.marginTop = "10px";
  fileBox.style.border = "1px solid #ddd";
  fileBox.style.borderRadius = "8px";

  const fileName = document.createElement("span");
  fileName.textContent = currentProject.file_name || "Project ZIP";

  const downloadBtn = document.createElement("button");
  downloadBtn.textContent = "Download ZIP";
  downloadBtn.style.marginLeft = "15px";

  downloadBtn.addEventListener("click", downloadZip);

  fileBox.append(fileName, downloadBtn);
  fileList.appendChild(fileBox);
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

  showMessage("Uploading ZIP file. Please wait.");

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
    showMessage("Could not save file details: " + error.message);
    input.value = "";
    return;
  }

  currentProject = data;

  if (oldPath) {
    await db.storage.from("project-files").remove([oldPath]);
  }

  displayFile();
  input.value = "";
  showMessage("ZIP uploaded successfully!");
}

async function downloadZip() {
  if (!currentProject.file_path) {
    showMessage("No ZIP file available.");
    return;
  }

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
  link.target = "_blank";
  link.click();
}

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

async function deleteProject() {
  const confirmDelete = confirm(
    "Are you sure you want to delete this project?"
  );

  if (!confirmDelete) return;

  if (currentProject.file_path) {
    const { error: storageError } = await db.storage
      .from("project-files")
      .remove([currentProject.file_path]);

    if (storageError) {
      showMessage("Could not delete ZIP file: " + storageError.message);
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

  showMessage("Project deleted successfully!");
  window.location.href = "index.html";
}

function previewProject() {
  showMessage(
    "Live Preview is not connected yet. We will set it up separately."
  );
}

async function initializeProject() {
  const loggedIn = await checkLogin();
  if (!loggedIn) return;

  await loadProject();

  if ($("uploadBtn")) {
    $("uploadBtn").addEventListener("click", () => {
      $("zipInput")?.click();
    });
  }

  if ($("zipInput")) {
    $("zipInput").addEventListener("change", uploadZip);
  }

  if ($("renameBtn")) {
    $("renameBtn").addEventListener("click", renameProject);
  }

  if ($("deleteBtn")) {
    $("deleteBtn").addEventListener("click", deleteProject);
  }

  if ($("previewBtn")) {
    $("previewBtn").addEventListener("click", previewProject);
  }
}

initializeProject();
