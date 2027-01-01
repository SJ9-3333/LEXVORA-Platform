// ==========================================
// LEXVORA PLATFORM
// WEBSITE PUBLISHING SYSTEM
// publish.js
// ==========================================

"use strict";

// SUPABASE CONNECTION
if (!window.supabase) {
  throw new Error("Supabase library missing.");
}

if (!window.SUPABASE_URL || !window.SUPABASE_KEY) {
  throw new Error("Supabase keys missing.");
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
// INITIALIZE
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

    const projectId = params.get("id");

    if (projectId) {
      $("projectId").value = projectId;
      await loadProject(projectId);
    }

  } catch (error) {

    console.error("Publisher error:", error);

    $("status").textContent = error.message;

  }
}

// ==========================================
// LOAD PROJECT
// ==========================================

async function loadProject(projectId) {

  const { data, error } = await db
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .eq("user_id", currentUser.id)
    .single();

  if (error || !data) {
    $("status").textContent =
      "Project not found or access denied.";
    return;
  }

  currentProject = data;

  $("siteName").value = data.name || "";

  $("status").textContent =
    "Project connected successfully.";

}

// ==========================================
// PUBLISH WEBSITE
// ==========================================

async function publishWebsite() {

  if (!currentUser) {
    alert("Please login first.");
    return;
  }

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

  try {

    // Secure server-side publishing.
    // Edge Function must be deployed separately.

    const { data, error } = await db.functions.invoke(
      "publish-website",
      {
        body: {
          project_id: currentProject.id,
          site_name: siteName
        }
      }
    );

    if (error) throw error;

    if (!data || !data.success || !data.public_url) {
      throw new Error(
        data?.message || "Publishing failed."
      );
    }

    websiteURL = data.public_url;

    $("publishStatus").textContent =
      "Published Successfully ✓";

    $("status").innerHTML =
      'Website URL: <a href="' +
      websiteURL +
      '" target="_blank" rel="noopener">' +
      websiteURL +
      '</a>';

    button.textContent = "Published";

  } catch (error) {

    console.error(error);

    $("status").textContent =
      "Publishing Error: " + error.message;

    button.textContent = "Publish Website";

  } finally {

    button.disabled = false;

  }

}

// ==========================================
// COPY WEBSITE URL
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
// VISIT WEBSITE
// ==========================================

function visitWebsite() {

  if (!websiteURL) {
    alert("Website is not published yet.");
    return;
  }

  window.open(
    websiteURL,
    "_blank",
    "noopener"
  );

}

// ==========================================
// UNPUBLISH WEBSITE
// ==========================================

async function unpublishWebsite() {

  if (!currentProject || !websiteURL) {
    alert("No published website found.");
    return;
  }

  if (!confirm("Are you sure you want to unpublish?")) {
    return;
  }

  const button = $("unpublishBtn");

  button.disabled = true;

  try {

    const { data, error } = await db.functions.invoke(
      "unpublish-website",
      {
        body: {
          project_id: currentProject.id
        }
      }
    );

    if (error) throw error;

    if (!data || !data.success) {
      throw new Error(
        data?.message || "Unpublishing failed."
      );
    }

    websiteURL = "";

    $("publishStatus").textContent =
      "Not Published";

    $("status").textContent =
      "Website unpublished successfully.";

  } catch (error) {

    $("status").textContent =
      "Error: " + error.message;

  } finally {

    button.disabled = false;

  }

}

// ==========================================
// BUTTON EVENTS
// ==========================================

$("publishBtn").onclick = publishWebsite;

$("copyBtn").onclick = copyWebsiteURL;

$("visitBtn").onclick = visitWebsite;

$("unpublishBtn").onclick = unpublishWebsite;

// ==========================================
// START
// ==========================================

initializePublisher();
