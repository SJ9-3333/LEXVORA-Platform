// ==================================
// LEXVORA PLATFORM
// SUPABASE DATABASE + STORAGE
// ==================================

const db = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_KEY
);

const zipInput = document.getElementById("zipInput");
const projectGrid = document.getElementById("projectGrid");

// Check logged-in user
async function checkUser() {
  const { data, error } = await db.auth.getUser();

  if (error || !data.user) {
    alert("Please login first.");
    window.location.href = "auth.html";
    return null;
  }

  return data.user;
}

// Create project
async function createProject() {
  const user = await checkUser();
  if (!user) return;

  const name = prompt("Enter your project name:");
  if (!name || !name.trim()) return;

  const { error } = await db
    .from("projects")
    .insert({
      user_id: user.id,
      title: name.trim(),
      visibility: "private"
    });

  if (error) {
    alert(error.message);
    return;
  }

  alert("Project created successfully!");
  loadProjects();
}

// Upload ZIP
async function uploadZip() {
  const user = await checkUser();
  if (!user) return;

  zipInput.click();
}

// ZIP file selection
zipInput.addEventListener("change", async () => {
  const user = await checkUser();
  if (!user) return;

  const file = zipInput.files[0];
  if (!file) return;

  if (!file.name.toLowerCase().endsWith(".zip")) {
    alert("Please select a ZIP file.");
    zipInput.value = "";
    return;
  }

  const projectName = file.name.replace(/\.zip$/i, "");
  const filePath = `${user.id}/${Date.now()}-${file.name}`;

  const { error: uploadError } = await db.storage
    .from("project-files")
    .upload(filePath, file);

  if (uploadError) {
    alert(uploadError.message);
    zipInput.value = "";
    return;
  }

  const { error: dbError } = await db
    .from("projects")
    .insert({
      user_id: user.id,
      title: projectName,
      visibility: "private",
      file_name: file.name,
      file_path: filePath,
      file_size: file.size
    });

  if (dbError) {
    await db.storage.from("project-files").remove([filePath]);
    alert(dbError.message);
    zipInput.value = "";
    return;
  }

  alert("ZIP uploaded successfully!");
  zipInput.value = "";
  loadProjects();
});

// Load projects
async function loadProjects() {
  const user = await checkUser();
  if (!user) return;

  const { data, error } = await db
    .from("projects")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    alert(error.message);
    return;
  }

  projectGrid.innerHTML = "";

  data.forEach(project => {
    const card = document.createElement("article");
    card.className = "project";
    card.dataset.name = project.title.toLowerCase();

    const thumb = document.createElement("div");
    thumb.className = "thumb";
    thumb.textContent = "📦";

    const info = document.createElement("div");
    info.className = "project-info";

    const titleRow = document.createElement("div");
    titleRow.className = "project-title";

    const title = document.createElement("span");
    title.textContent = project.title;

    const badge = document.createElement("span");
    badge.className = "badge private";
    badge.textContent = project.visibility;

    titleRow.append(title, badge);
    info.append(titleRow);

    if (project.file_path) {
      const download = document.createElement("button");
      download.className = "btn";
      download.textContent = "Download ZIP";
      download.addEventListener("click", () => downloadProject(project));
      info.append(download);
    }

    card.append(thumb, info);
    projectGrid.append(card);
  });

  document.getElementById("projectCount").textContent = data.length;
  document.getElementById("emptyState").style.display =
    data.length ? "none" : "block";
}

// Download ZIP
async function downloadProject(project) {
  const { data, error } = await db.storage
    .from("project-files")
    .download(project.file_path);

  if (error) {
    alert(error.message);
    return;
  }

  const url = URL.createObjectURL(data);
  const link = document.createElement("a");

  link.href = url;
  link.download = project.file_name;
  link.click();

  URL.revokeObjectURL(url);
}

// Connect buttons
document.getElementById("createBtn")
  .addEventListener("click", createProject);

document.getElementById("createQuick")
  .addEventListener("click", createProject);

document.getElementById("uploadBtn")
  .addEventListener("click", uploadZip);

document.getElementById("uploadNav")
  .addEventListener("click", uploadZip);

// Search projects
document.getElementById("searchInput")
  .addEventListener("input", () => {
    const query = document.getElementById("searchInput").value.toLowerCase();

    document.querySelectorAll("#projectGrid .project").forEach(card => {
      card.style.display = card.dataset.name.includes(query) ? "" : "none";
    });
  });

// Start
(async function init() {
  const user = await checkUser();
  if (user) await loadProjects();
})();
