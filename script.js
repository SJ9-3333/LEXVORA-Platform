// LEXVORA PLATFORM

const db = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_KEY
);

const projectGrid = document.getElementById("projectGrid");
const zipInput = document.getElementById("zipInput");

let currentUser = null;

// CHECK LOGIN
async function checkUser() {
  const { data, error } = await db.auth.getUser();

  if (error || !data.user) {
    window.location.href = "auth.html";
    return null;
  }

  currentUser = data.user;
  return currentUser;
}

// UPDATE PROFILE DISPLAY
async function updateProfile(user) {
  const name =
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "User";

  document.getElementById("userName").textContent = name;
  document.getElementById("userAvatar").textContent =
    name.charAt(0).toUpperCase();

  document.getElementById("loginBtn").hidden = true;
  document.getElementById("logoutBtn").hidden = false;
}

// LOGOUT
document.getElementById("logoutBtn").addEventListener("click", async () => {
  await db.auth.signOut();
  window.location.href = "auth.html";
});

// CREATE PROJECT
async function createProject() {
  const user = currentUser || await checkUser();
  if (!user) return;

  const name = prompt("Enter your project name:");

  if (!name || !name.trim()) return;

  const { error } = await db.from("projects").insert({
    user_id: user.id,
    title: name.trim(),
    visibility: "private"
  });

  if (error) {
    alert("Project creation failed: " + error.message);
    return;
  }

  alert("Project created successfully!");
  await loadProjects(user);
}

// UPLOAD ZIP
async function uploadZip() {
  const user = currentUser || await checkUser();
  if (!user) return;

  zipInput.click();
}

zipInput.addEventListener("change", async () => {
  const file = zipInput.files[0];
  if (!file || !currentUser) return;

  if (!file.name.toLowerCase().endsWith(".zip")) {
    alert("Please select a ZIP file.");
    zipInput.value = "";
    return;
  }

  const path = `${currentUser.id}/${Date.now()}-${file.name}`;

  const { error: uploadError } = await db.storage
    .from("project-files")
    .upload(path, file);

  if (uploadError) {
    alert("Upload failed: " + uploadError.message);
    zipInput.value = "";
    return;
  }

  const { error: insertError } = await db.from("projects").insert({
    user_id: currentUser.id,
    title: file.name.replace(/\.zip$/i, ""),
    visibility: "private",
    file_name: file.name,
    file_path: path,
    file_size: file.size
  });

  if (insertError) {
    await db.storage.from("project-files").remove([path]);
    alert("Project save failed: " + insertError.message);
  } else {
    alert("Project uploaded successfully!");
    await loadProjects(currentUser);
  }

  zipInput.value = "";
});

// LOAD PROJECTS
async function loadProjects(user) {
  const { data, error } = await db
    .from("projects")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    alert("Could not load projects: " + error.message);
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
    badge.className = "badge" +
      (project.visibility === "private" ? " private" : "");
    badge.textContent = project.visibility;

    titleRow.append(title, badge);

    const meta = document.createElement("div");
    meta.className = "meta";

    const date = document.createElement("span");
    date.textContent = new Date(project.created_at).toLocaleDateString();

    meta.appendChild(date);

    if (project.file_path) {
      const download = document.createElement("button");
      download.textContent = "Download";
      download.addEventListener("click", () => downloadProject(project));
      meta.appendChild(download);
    }

    info.append(titleRow, meta);
    card.append(thumb, info);
    projectGrid.appendChild(card);
  });

  document.getElementById("projectCount").textContent = data.length;

  document.getElementById("emptyState").style.display =
    data.length ? "none" : "block";

  filterProjects();
}

// DOWNLOAD PROJECT
async function downloadProject(project) {
  const { data, error } = await db.storage
    .from("project-files")
    .download(project.file_path);

  if (error) {
    alert("Download failed: " + error.message);
    return;
  }

  const url = URL.createObjectURL(data);
  const link = document.createElement("a");

  link.href = url;
  link.download = project.file_name || "project.zip";
  link.click();

  URL.revokeObjectURL(url);
}

// SEARCH
function filterProjects() {
  const query = document.getElementById("searchInput").value.toLowerCase();
  let visible = 0;

  [...projectGrid.children].forEach(card => {
    const match = (card.dataset.name || "").includes(query);
    card.style.display = match ? "" : "none";
    if (match) visible++;
  });

  document.getElementById("emptyState").style.display =
    visible ? "none" : "block";
}

// BUTTON EVENTS
document.getElementById("createBtn")
  .addEventListener("click", createProject);

document.getElementById("createQuick")
  .addEventListener("click", createProject);

document.getElementById("uploadBtn")
  .addEventListener("click", uploadZip);

document.getElementById("uploadNav")
  .addEventListener("click", uploadZip);

document.getElementById("searchInput")
  .addEventListener("input", filterProjects);

document.getElementById("viewAll")
  .addEventListener("click", () => {
    document.getElementById("searchInput").value = "";
    filterProjects();
  });

// INITIALIZE
async function initialize() {
  const user = await checkUser();
  if (!user) return;

  await updateProfile(user);
  await loadProjects(user);
}

initialize();
