// =====================================
// LEXVORA PLATFORM
// =====================================


// =====================================
// SUPABASE CONNECTION
// =====================================

const db = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_KEY
);


// =====================================
// ELEMENTS
// =====================================

const projectGrid = document.getElementById("projectGrid");
const zipInput = document.getElementById("zipInput");

let currentUser = null;


// =====================================
// ACTIVITY TRACKING
// =====================================

function saveActivity(message) {

  let activities = JSON.parse(
    localStorage.getItem("lexvoraActivities") || "[]"
  );

  activities.unshift({
    message: message,
    date: new Date().toLocaleString()
  });

  localStorage.setItem(
    "lexvoraActivities",
    JSON.stringify(activities.slice(0, 10))
  );

  updateRecentActivity();
}


function updateRecentActivity() {

  const element = document.getElementById("recentActivity");

  if (!element) return;

  const activities = JSON.parse(
    localStorage.getItem("lexvoraActivities") || "[]"
  );

  element.innerHTML = "";

  if (!activities.length) {
    element.textContent = "No recent activity";
    return;
  }

  activities.forEach(item => {

    const row = document.createElement("p");

    row.textContent = item.message + " - " + item.date;

    element.appendChild(row);

  });

}


// =====================================
// CHECK LOGIN
// =====================================

async function checkUser() {

  const { data, error } = await db.auth.getUser();

  if (error || !data.user) {

    window.location.href = "auth.html";

    return null;
  }

  currentUser = data.user;

  return currentUser;
}


// =====================================
// UPDATE PROFILE
// =====================================

async function updateProfile(user) {

  const name =
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "User";

  const userName = document.getElementById("userName");
  const userAvatar = document.getElementById("userAvatar");
  const loginBtn = document.getElementById("loginBtn");
  const logoutBtn = document.getElementById("logoutBtn");

  if (userName) {
    userName.textContent = name;
  }

  if (userAvatar) {
    userAvatar.textContent = name.charAt(0).toUpperCase();
  }

  if (loginBtn) loginBtn.hidden = true;

  if (logoutBtn) logoutBtn.hidden = false;

}


// =====================================
// LOGOUT
// =====================================

document.getElementById("logoutBtn")
  ?.addEventListener("click", async () => {

    await db.auth.signOut();

    window.location.href = "auth.html";

  });


// =====================================
// CREATE PROJECT
// =====================================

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

  saveActivity("New project created");

  await loadProjects(user);

  await updateStorageUsage();

}


// =====================================
// UPLOAD ZIP
// =====================================

async function uploadZip() {

  const user = currentUser || await checkUser();

  if (!user) return;

  if (zipInput) zipInput.click();

}


if (zipInput) {

  zipInput.addEventListener("change", async () => {

    const file = zipInput.files[0];

    if (!file || !currentUser) return;

    if (!file.name.toLowerCase().endsWith(".zip")) {

      alert("Please select a ZIP file.");

      zipInput.value = "";

      return;
    }

    const path =
      `${currentUser.id}/${Date.now()}-${file.name}`;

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

      saveActivity("Project uploaded");

      await loadProjects(currentUser);

      await updateStorageUsage();

    }

    zipInput.value = "";

  });

}


// =====================================
// LOAD PROJECTS
// =====================================

async function loadProjects(user) {

  if (!projectGrid || !user) return;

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

    card.dataset.name = (project.title || "").toLowerCase();

    card.style.cursor = "pointer";


    // OPEN PROJECT

    card.addEventListener("click", () => {

      window.location.href =
        "project.html?id=" + encodeURIComponent(project.id);

    });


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

    date.textContent =
      new Date(project.created_at).toLocaleDateString();

    meta.appendChild(date);


    // DOWNLOAD BUTTON

    if (project.file_path) {

      const download = document.createElement("button");

      download.textContent = "Download";

      download.addEventListener("click", event => {

        event.stopPropagation();

        downloadProject(project);

      });

      meta.appendChild(download);

    }


    info.append(titleRow, meta);

    card.append(thumb, info);

    projectGrid.appendChild(card);

  });


  // PROJECT COUNT

  const count = document.getElementById("projectCount");

  if (count) {

    count.textContent = data.length;

  }


  // EMPTY STATE

  const emptyState = document.getElementById("emptyState");

  if (emptyState) {

    emptyState.style.display =
      data.length ? "none" : "block";

  }

  filterProjects();

}


// =====================================
// DOWNLOAD PROJECT
// =====================================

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

  document.body.appendChild(link);

  link.click();

  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);

  // DOWNLOAD COUNT

  let downloads = Number(
    localStorage.getItem("lexvoraDownloads") || 0
  );

  downloads++;

  localStorage.setItem(
    "lexvoraDownloads",
    downloads
  );

  updateDownloadCount();

  saveActivity("Project downloaded");

}


// =====================================
// DOWNLOAD COUNT
// =====================================

function updateDownloadCount() {

  const downloads = Number(
    localStorage.getItem("lexvoraDownloads") || 0
  );

  const element =
    document.getElementById("downloadsCount") ||
    document.getElementById("downloadCount");

  if (element) {

    element.textContent = downloads;

  }

}


// =====================================
// SEARCH PROJECTS
// =====================================

function filterProjects() {

  const searchInput = document.getElementById("searchInput");

  if (!searchInput || !projectGrid) return;

  const query = searchInput.value.toLowerCase();

  let visible = 0;

  [...projectGrid.children].forEach(card => {

    const match =
      (card.dataset.name || "").includes(query);

    card.style.display = match ? "" : "none";

    if (match) visible++;

  });

  const emptyState = document.getElementById("emptyState");

  if (emptyState) {

    emptyState.style.display =
      visible ? "none" : "block";

  }

}


// =====================================
// MY PROJECTS
// =====================================

async function openMyProjects() {

  if (!currentUser) return;

  saveActivity("My Projects opened");

  await loadProjects(currentUser);

  projectGrid?.scrollIntoView({
    behavior: "smooth"
  });

}


// =====================================
// PUBLIC PROJECTS
// =====================================

async function openPublicProjects() {

  saveActivity("Public Projects opened");

  if (!projectGrid) return;

  projectGrid.innerHTML = "<p>Loading public projects...</p>";

  const { data, error } = await db
    .from("projects")
    .select("*")
    .eq("visibility", "public")
    .order("created_at", { ascending: false });

  if (error) {

    projectGrid.innerHTML =
      "<p>Could not load public projects.</p>";

    return;
  }

  projectGrid.innerHTML = "";

  if (!data || data.length === 0) {

    projectGrid.innerHTML =
      "<p>No public projects available.</p>";

    return;
  }

  data.forEach(project => {

    const card = document.createElement("article");

    card.className = "project";

    const title = document.createElement("h3");

    title.textContent = project.title || "Untitled Project";

    const description = document.createElement("p");

    description.textContent = project.description || "";

    const button = document.createElement("button");

    button.textContent = "Open Project";

    button.addEventListener("click", () => {

      window.location.href =
        "project.html?id=" + encodeURIComponent(project.id);

    });

    card.append(title, description, button);

    projectGrid.appendChild(card);

  });

  projectGrid.scrollIntoView({
    behavior: "smooth"
  });

}


// =====================================
// STORAGE USAGE
// =====================================

async function updateStorageUsage() {

  if (!currentUser) return;

  const { data, error } = await db
    .from("projects")
    .select("file_size")
    .eq("user_id", currentUser.id);

  if (error) return;

  const bytes = (data || []).reduce(
    (total, item) => total + Number(item.file_size || 0),
    0
  );

  const mb = (bytes / (1024 * 1024)).toFixed(2);

  const element =
    document.getElementById("storageUsage") ||
    document.getElementById("storageUsed");

  if (element) {

    element.textContent = mb + " MB";

  }

}


// =====================================
// NAVIGATION BUTTONS
// =====================================

document.querySelectorAll("[data-view]").forEach(button => {

  button.addEventListener("click", async () => {

    const view = button.dataset.view;

    if (view === "Dashboard") {

      window.location.href = "index.html";

    }

    else if (view === "My Projects") {

      await openMyProjects();

    }

    else if (view === "Public Projects") {

      await openPublicProjects();

    }

    else if (view === "Premium Plans") {

      window.location.href = "pricing.html";

    }

  });

});


// =====================================
// CREATE BUTTONS
// =====================================

document.getElementById("createBtn")
  ?.addEventListener("click", createProject);

document.getElementById("createQuick")
  ?.addEventListener("click", createProject);


// =====================================
// UPLOAD BUTTONS
// =====================================

document.getElementById("uploadBtn")
  ?.addEventListener("click", uploadZip);

document.getElementById("uploadNav")
  ?.addEventListener("click", uploadZip);


// =====================================
// BROWSE PROJECTS
// =====================================

document.getElementById("browseProjects")
  ?.addEventListener("click", openPublicProjects);


// =====================================
// UPGRADE PLAN
// =====================================

document.getElementById("plansBtn")
  ?.addEventListener("click", () => {

    window.location.href = "pricing.html";

  });


// =====================================
// ACCOUNT BUTTON
// =====================================

document.getElementById("accountBtn")
  ?.addEventListener("click", () => {

    window.location.href = "account.html";

  });


// =====================================
// TOTAL PROJECTS
// =====================================

document.getElementById("projectCount")
  ?.addEventListener("click", openMyProjects);


// =====================================
// VIEW ALL
// =====================================

document.getElementById("viewAll")
  ?.addEventListener("click", async () => {

    const searchInput = document.getElementById("searchInput");

    if (searchInput) {

      searchInput.value = "";

    }

    await openMyProjects();

  });


// =====================================
// SEARCH INPUT
// =====================================

document.getElementById("searchInput")
  ?.addEventListener("input", filterProjects);


// =====================================
// INITIALIZE
// =====================================

async function initialize() {

  const user = await checkUser();

  if (!user) return;

  await updateProfile(user);

  await loadProjects(user);

  await updateStorageUsage();

  updateDownloadCount();

  updateRecentActivity();

}


initialize();
