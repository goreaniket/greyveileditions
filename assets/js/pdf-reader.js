import { supabase, getCurrentSessionOnce } from "./supabase-client.js";

const status = document.querySelector("#pdf-status");
const open = document.querySelector("#pdf-open");
const frame = document.querySelector("#pdf-frame");
const slug = new URLSearchParams(location.search).get("book") || "";

const showLink = (href, label) => {
  open.href = href;
  open.textContent = label;
  open.hidden = false;
};

const readPdf = async () => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 90) {
    status.textContent = "Select a book from the Library to open its PDF.";
    return;
  }
  const { data: { session }, error: sessionError } = await getCurrentSessionOnce();
  if (sessionError) throw sessionError;
  if (!session) {
    status.textContent = "Sign in to check your access to this book.";
    const next = `${location.pathname}${location.search}`;
    showLink(`/auth/login/?next=${encodeURIComponent(next)}`, "Sign in to read");
    return;
  }
  const { data, error } = await supabase.storage.from("book-files").createSignedUrl(`${slug}.pdf`, 300);
  if (error || !data?.signedUrl) {
    status.textContent = "This PDF is unavailable from your current account.";
    return;
  }
  showLink(data.signedUrl, "Open PDF in a new tab");
  open.target = "_blank";
  open.rel = "noopener noreferrer";
  frame.src = data.signedUrl;
  frame.hidden = false;
  status.textContent = "";
};

readPdf().catch(() => {
  status.textContent = "The PDF reader could not check your access. Refresh this page to try again.";
});
