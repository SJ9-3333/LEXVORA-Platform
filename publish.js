// ==========================================
// LEXVORA PLATFORM
// WEBSITE PUBLISHING SYSTEM
// COMPLETE publish.js
// ==========================================

"use strict";

// ==========================================
// 1. SUPABASE CONNECTION
// ==========================================

if (!window.supabase) {
  throw new Error("Supabase library missing.");
}

if (!window.SUPABASE_URL || !window.SUPABASE_KEY) {
  throw new Error("Supabase configuration missing.");
}

const db = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_KEY
);

const $ = id => document.getElementById(id);

let currentUser = null;
let currentProject = null;
let websiteURL = "";

// ==========================================
// 2. INITIALIZE
// ==========================================

async function initializePublisher() {
  try {
    const {
      data: { user },
      error
    } = await db.auth.getUser();

    if (error || !user) {
      alert("Please login first.");
      window.location.href = "auth.html";
      return;
    }

    currentUser = user;

    const params = new URLSearchParams(
      window.location.search
    );

    const projectId =
      params.get("id") || $("projectId").value.trim();

    if (projectId) {
      $("projectId").value = projectId;
      await loadProject(projectId);
    }

  } catch (error) {
    console.error("Publisher initialization:", error);
    $("status").textContent = error.message;
  }
}

// ==========================================
// 3. LOAD PROJECT
// ==========================================

async function loadProject(projectId) {
  try {
    $("status").textContent = "Loading project...";

    const { data, error } = await db
      .from("projects")
      .select("*")
      .eq("id", projectId)
      .eq("user_id", currentUser.id)
      .single();

    if (error || !data) {
      currentProject = null;

      $("status").textContent =
        "Project not found or access denied.";

      return;
    }

    currentProject = data;

    $("siteName").value = data.name || "";

    $("status").textContent =
      "Project connected successfully.";

  } catch (error) {
    console.error(error);
    $("status").textContent = error.message;
  }
}

// ==========================================
// 4. PUBLISH WEBSITE
// ==========================================

async function publishWebsite() {
  if (!currentUser) {
    alert("Please login first.");
    return;
  }

  try {
    if (!currentProject) {
      const id = $("projectId").value.trim();

      if (!id) {
        alert("Enter Project ID.");
        return;
      }

      await loadProject(id);
    }

    if (!currentProject) return;

    const siteName = $("siteName").value.trim();

    if (!siteName) {
      alert("Enter website name.");
      return;
    }

    const button = $("publishBtn");

    button.disabled = true;
    button.textContent = "Publishing...";

    $("status").textContent =
      "Connecting to publishing server...";

    // Get current login token
    const {
      data: { session },
      error: sessionError
    } = await db.auth.getSession();

    if (sessionError || !session) {
      throw new Error("Login session expired. Please login again.");
    }

    // Call deployed Edge Function
    const { data, error } = await db.functions.invoke(
      "smooth-responder",
      {
        body: {
          projectId: currentProject.id
        },
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      }
    );

    if (error) {
      throw error;
    }

    if (!data || !data.success || !data.url) {
      throw new Error(
        data?.error ||
        data?.message ||
        "Website publishing failed."
      );
    }

    // Save public URL
    websiteURL = data.url;

    $("publishStatus").textContent =
      "Published Successfully ✓";

    $("status").innerHTML = "";

    const link = document.createElement("a");

    link.href = websiteURL;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = websiteURL;

    $("status").append(
      document.createTextNode("Website URL: "),
      link
    );

    button.textContent = "Published";

    console.log("Published URL:", websiteURL);

    alert("Website published successfully!");

  } catch (error) {
    console.error("Publishing error:", error);

    $("status").textContent =
      "Publishing Error: " +
      (error.message || String(error));

    $("publishStatus").textContent =
      "Publishing Failed";

    $("publishBtn").textContent =
      "Publish Website";

  } finally {
    $("publishBtn").disabled = false;
  }
}

// ==========================================
// 5. COPY WEBSITE URL
// ==========================================

async function copyWebsiteURL() {
  if (!websiteURL) {
    alert("Website is not published yet.");
    return;
  }

  try {
    await navigator.clipboard.writeText(websiteURL);

    $("status").textContent =
      "Website URL copied successfully!";

  } catch (error) {
    alert("Unable to copy URL.");
  }
}

// ==========================================
// 6. VISIT WEBSITE
// ==========================================

function visitWebsite() {
  if (!websiteURL) {
    alert("Website is not published yet.");
    return;
  }

  window.open(
    websiteURL,
    "_blank",
    "noopener,noreferrer"
  );
}

// ==========================================
// 7. UNPUBLISH WEBSITE
// ==========================================

async function unpublishWebsite() {
  alert(
    "Unpublish feature is not configured yet. " +
    "We will add its secure Edge Function next."
  );
}

// ==========================================
// 8. BUTTON EVENTS
// ==========================================

document.addEventListener("DOMContentLoaded", () => {

  if ($("publishBtn")) {
    $("publishBtn").onclick = publishWebsite;
  }

  if ($("copyBtn")) {
    $("copyBtn").onclick = copyWebsiteURL;
  }

  if ($("visitBtn")) {
    $("visitBtn").onclick = visitWebsite;
  }

  if ($("unpublishBtn")) {
    $("unpublishBtn").onclick = unpublishWebsite;
  }

  initializePublisher();

});
