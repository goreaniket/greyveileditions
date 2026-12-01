const header = document.querySelector("[data-header]");
const nav = document.querySelector("[data-nav]");
const navToggle = document.querySelector("[data-nav-toggle]");
const cursorGlow = document.querySelector(".cursor-glow");
const year = document.getElementById("year");
const currentCopyrightYear = "2026";
const finePointer = window.matchMedia("(pointer: fine)").matches;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const mainScriptUrl = document.currentScript?.src || new URL("/assets/js/main.js", window.location.href).href;
const localAssetUrl = (name) => new URL(name, mainScriptUrl).href;
const loginPath = "/auth/login/";
const accountPath = "/account/";
const adminPath = "/admin/";
const adminRoles = new Set(["admin", "super_admin"]);
const catalogLoadTimeoutMs = 15000;

const withTimeout = (promise, timeoutMs, message) => {
  let timer = 0;
  const timeout = new Promise((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timer));
};

document.body.dataset.accessState = "resolving";

if (year) year.textContent = currentCopyrightYear;

const updateHeader = () => header?.classList.toggle("scrolled", window.scrollY > 24);
updateHeader();
window.addEventListener("scroll", updateHeader, { passive: true });

navToggle?.addEventListener("click", () => {
  if (!nav) return;

  const open = nav.classList.toggle("open");
  navToggle.setAttribute("aria-expanded", String(open));
  navToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
});

const createAuthLink = (href, text, className = "") => {
  const link = document.createElement("a");
  link.href = href;
  if (className) link.className = className;
  link.textContent = text;
  return link;
};

const renderLoginNav = (slot) => {
  slot.replaceChildren(createAuthLink(loginPath, "Log in", "auth-nav__login"));
};

const renderPendingNav = (slot) => {
  const pending = document.createElement("span");
  pending.className = "auth-nav__login";
  pending.textContent = "Account";
  pending.setAttribute("aria-busy", "true");
  slot.replaceChildren(pending);
};

const renderProfileNav = (slot, user, profile, authModule) => {
  const role = profile?.role || "customer";
  const details = document.createElement("details");
  details.className = "auth-menu";

  const summary = document.createElement("summary");
  summary.textContent = profile?.display_name
    || user?.user_metadata?.display_name
    || user?.email?.split("@")[0]
    || "My Account";

  const panel = document.createElement("div");
  panel.className = "auth-menu__panel";
  panel.append(createAuthLink(accountPath, "My Account"));

  if (adminRoles.has(role)) {
    panel.append(createAuthLink(adminPath, "Admin Portal"));
  }

  const logout = document.createElement("button");
  logout.type = "button";
  logout.textContent = "Logout";
  logout.addEventListener("click", async () => {
    logout.disabled = true;
    logout.textContent = "Logging out...";
    renderLoginNav(slot);
    try {
      await authModule.signOut();
      window.location.assign(loginPath);
    } catch (error) {
      console.error("Navigation logout failed", {
        name: error?.name,
        message: error?.message,
        code: error?.code,
      });
      logout.disabled = false;
      logout.textContent = "Logout";
      renderProfileNav(slot, user, profile, authModule);
    }
  });

  panel.append(logout);
  details.append(summary, panel);
  slot.replaceChildren(details);
};

const initAuthNavigation = async () => {
  const navs = Array.from(document.querySelectorAll("[data-nav]"));
  if (!navs.length) return;

  const slots = navs.map((navNode) => {
    const existing = navNode.querySelector("[data-auth-nav]");
    if (existing) return existing;

    const slot = document.createElement("div");
    slot.className = "auth-nav";
    slot.dataset.authNav = "";
    slot.setAttribute("aria-live", "polite");
    renderLoginNav(slot);
    navNode.append(slot);
    return slot;
  });

  slots.forEach(renderPendingNav);

  try {
    const authModule = await import(new URL("auth.js", mainScriptUrl).href);
    const user = await authModule.getCurrentUser();

    if (!user) {
      slots.forEach(renderLoginNav);
      return {
        user: null,
        profile: null,
        role: "guest",
      };
    }

    const profile = await authModule.getCurrentProfile(user);
    slots.forEach((slot) => renderProfileNav(slot, user, profile, authModule));
    window.addEventListener("greyveil:profile-changed", (event) => {
      const nextUser = event.detail?.user;
      const nextProfile = event.detail?.profile;
      if (!nextUser || !nextProfile) return;
      slots.forEach((slot) => renderProfileNav(slot, nextUser, nextProfile, authModule));
    });
    return {
      user,
      profile,
      role: profile?.role || "customer",
    };
  } catch (error) {
    console.info("Navigation auth state could not be loaded.", {
      name: error?.name,
      message: error?.message,
      code: error?.code,
    });
    slots.forEach(renderLoginNav);
    return {
      user: null,
      profile: null,
      role: "guest",
    };
  }
};

let contentSurfaceRecords = null;
let contentVisibilityRun = 0;
let authRefreshTimer = 0;

const setAccessPending = () => {
  document.body.dataset.accessState = "resolving";
};

const setAccessResolved = (runId) => {
  if (runId === contentVisibilityRun) {
    document.body.dataset.accessState = "resolved";
  }
};

const directContentState = {
  target: null,
  main: null,
  footer: null,
  title: document.title,
  descriptionNode: document.querySelector("meta[name='description']"),
  description: document.querySelector("meta[name='description']")?.getAttribute("content") || "",
  mainNodes: null,
  footerHidden: false,
  footerCaptured: false,
  unavailable: false,
};

const slugifyContent = (value) => String(value || "")
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "");

const parseContentTarget = (href) => {
  if (!href) return "";

  const url = new URL(href, window.location.href);
  const segments = url.pathname.split("/").filter(Boolean);
  const projectIndex = segments.indexOf("projects");
  if (projectIndex < 0) return { kind: "", slug: "" };

  const booksIndex = segments.indexOf("books");
  if (booksIndex >= 0) {
    const rawSlug = segments[booksIndex + 1] || "";
    const slug = rawSlug.replace(/\.(?:html|pdf)$/i, "");
    return { kind: slug ? "book" : "", slug };
  }

  const projectSegments = segments.slice(projectIndex + 1);
  const seriesSlug = projectSegments[0] === "human-experience"
    ? projectSegments[1] || ""
    : projectSegments[0] || "";
  if (seriesSlug && seriesSlug !== "index.html") {
    return { kind: "series", slug: seriesSlug };
  }

  return { kind: "", slug: "" };
};

const targetFromLink = (link) => {
  const target = parseContentTarget(link.getAttribute("href"));
  if (hasContentTarget(target)) return target;

  const url = new URL(link.getAttribute("href") || "", window.location.href);
  const segments = url.pathname.split("/").filter(Boolean);
  const isProjectsRoot = segments[0] === "projects" && (segments.length === 1 || segments[1] === "index.html");
  const label = link.textContent.trim();

  if (isProjectsRoot && /collection/i.test(label)) {
    return { kind: "collection", slug: slugifyContent(label), title: label };
  }

  return { kind: "", slug: "" };
};

const contentCardInfo = (card) => {
  if (card.matches(".book-card")) {
    const href = card.querySelector("a[href*='books/']")?.getAttribute("href") || "";
    return parseContentTarget(href);
  }

  if (card.matches(".project-card")) {
    const href = card.getAttribute("href") || card.querySelector("a[href]")?.getAttribute("href") || "";
    return parseContentTarget(href);
  }

  return { kind: "", slug: "" };
};

const isLivedExperienceLanding = () => {
  const path = window.location.pathname.endsWith("/")
    ? window.location.pathname.slice(0, -1)
    : window.location.pathname;
  return document.body.classList.contains("series-landing")
    && path.endsWith("/projects/human-experience/lived-experience");
};

const currentPageTarget = () => {
  const target = parseContentTarget(window.location.href);
  if (target.kind === "series" && document.body.classList.contains("series-landing") && !isLivedExperienceLanding()) return target;

  const segments = window.location.pathname.split("/").filter(Boolean);
  const isProjectsRoot = segments[0] === "projects" && (segments.length === 1 || segments[1] === "index.html");
  const heading = isProjectsRoot ? document.querySelector("main h1")?.textContent.trim() : "";
  if (heading && /collection/i.test(heading)) {
    return { kind: "collection", slug: slugifyContent(heading), title: heading };
  }

  return { kind: "", slug: "" };
};

const hasContentTarget = (target) => Boolean(target?.kind && target?.slug);

const catalogMounts = () => Array.from(document.querySelectorAll("[data-catalog-series], [data-catalog-books], [data-catalog-journey]"));

const setCatalogMountPending = (mount) => {
  mount.setAttribute("aria-busy", "true");
};

const showCatalogMessage = (mount, message) => {
  const status = document.createElement("p");
  status.className = "catalog-status";
  status.textContent = message;
  mount.replaceChildren(status);
  mount.removeAttribute("aria-busy");
};

const collectContentSurfaceRecords = () => {
  if (contentSurfaceRecords) return contentSurfaceRecords;

  const records = [];
  const seen = new Set();
  const addRecord = (node, target) => {
    if (!node || !hasContentTarget(target) || seen.has(node)) return;
    seen.add(node);
    records.push({
      node,
      target,
      placeholder: null,
      detached: false,
    });
  };

  document.querySelectorAll(".project-card, .book-card").forEach((card) => {
    // The Lived Experience page is a public series index: keep its four
    // existing book cards and their current links visible while entitlement
    // data loads or is unavailable. Individual book detail pages retain
    // their normal access checks.
    if (isLivedExperienceLanding() && card.matches(".book-card")) return;
    addRecord(card, contentCardInfo(card));
  });

  document.querySelectorAll("a[href]").forEach((link) => {
    if (link.closest(".project-card, .book-card, [data-book-navigation]")) return;
    const target = targetFromLink(link);
    if (!hasContentTarget(target)) return;
    addRecord(link, target);
  });

  contentSurfaceRecords = records;
  return records;
};

const suspendNode = (node) => {
  if (!node?.isConnected) return;
  // Static catalog copy is already in the page. Keep it visible while the
  // asynchronous entitlement check updates only its access controls.
  node.dataset.accessPending = "";
  node.setAttribute("aria-busy", "true");
};

const suspendDirectNode = (node) => {
  if (!node?.isConnected) return;
  node.dataset.accessPending = "";
  node.setAttribute("aria-busy", "true");
  if ("inert" in node) node.inert = true;
};

const revealNode = (node) => {
  if (!node) return;
  node.hidden = false;
  delete node.dataset.accessPending;
  node.removeAttribute("aria-busy");
  if ("inert" in node) node.inert = false;
};

const detachRecord = (record) => {
  if (!record.placeholder) {
    record.placeholder = document.createComment("greyveil-filtered-content");
  }

  if (record.node.isConnected && !record.placeholder.isConnected) {
    record.node.before(record.placeholder);
  }

  record.node.remove();
  record.detached = true;
};

const attachRecord = (record) => {
  if (record.detached && record.placeholder?.parentNode) {
    record.placeholder.parentNode.insertBefore(record.node, record.placeholder);
  }

  record.detached = false;
  revealNode(record.node);
};

const suspendRecord = (record) => {
  if (!record.detached) suspendNode(record.node);
};

const suspendDirectContent = () => {
  const target = currentPageTarget();
  if (!hasContentTarget(target)) return null;

  const main = document.querySelector("main");
  if (!main) return target;

  directContentState.target = target;
  directContentState.main = main;
  directContentState.footer = document.querySelector(".site-footer");
  directContentState.title = directContentState.title || document.title;
  directContentState.descriptionNode = directContentState.descriptionNode || document.querySelector("meta[name='description']");
  directContentState.description = directContentState.description || directContentState.descriptionNode?.getAttribute("content") || "";
  if (!directContentState.mainNodes) {
    directContentState.mainNodes = Array.from(main.childNodes);
  }

  suspendDirectNode(main);
  if (directContentState.footer) {
    if (!directContentState.footerCaptured) {
      directContentState.footerHidden = directContentState.footer.hidden;
      directContentState.footerCaptured = true;
    }
    suspendNode(directContentState.footer);
  }

  return target;
};

const restoreDirectContent = () => {
  const { main, footer } = directContentState;
  if (!main) return;

  if (directContentState.unavailable && directContentState.mainNodes) {
    main.replaceChildren(...directContentState.mainNodes);
  }

  document.title = directContentState.title || document.title;
  if (directContentState.descriptionNode) {
    directContentState.descriptionNode.setAttribute("content", directContentState.description || "");
  }

  directContentState.unavailable = false;
  revealNode(main);
  if (footer) {
    footer.hidden = directContentState.footerHidden;
    if ("inert" in footer) footer.inert = false;
  }
};

const showUnavailableContent = () => {
  const main = directContentState.main || document.querySelector("main");
  if (!main) return;

  const section = document.createElement("section");
  section.className = "section page-shell content-unavailable";

  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.textContent = "Greyveil Editions";

  const heading = document.createElement("h1");
  heading.textContent = "This page is unavailable.";

  const copy = document.createElement("p");
  copy.className = "hero-text";
  copy.textContent = "The requested content is not available from this account.";

  const actions = document.createElement("div");
  actions.className = "button-row";
  actions.append(
    createAuthLink("/", "Back to Home", "button primary"),
    createAuthLink(accountPath, "My Account", "button ghost")
  );

  section.append(eyebrow, heading, copy, actions);
  main.replaceChildren(section);
  document.title = "Unavailable | Greyveil Editions";
  if (directContentState.descriptionNode) {
    directContentState.descriptionNode.setAttribute("content", "This Greyveil Editions page is unavailable.");
  }

  directContentState.unavailable = true;
  revealNode(main);
  if (directContentState.footer) {
    directContentState.footer.hidden = true;
    if ("inert" in directContentState.footer) directContentState.footer.inert = true;
  }
};

const restoreLink = (link) => {
  if (link.dataset.originalHref) link.setAttribute("href", link.dataset.originalHref);
  if (link.dataset.originalText) link.textContent = link.dataset.originalText;
  link.removeAttribute("aria-disabled");
};

const lockReaderLink = (link, user) => {
  if (!link.dataset.originalHref) link.dataset.originalHref = link.getAttribute("href") || "";
  if (!link.dataset.originalText) link.dataset.originalText = link.textContent;

  link.href = user ? accountPath : loginPath;
  link.textContent = user ? "Access required" : "Log in to read";
  link.setAttribute("aria-disabled", "true");
};

const purchaseContainerForLink = (link) => link.closest(".button-row, .card-actions") || link.parentElement;

const catalogPriceLabel = (amount) => {
  const paise = Number(amount);
  if (!Number.isInteger(paise) || paise <= 0) return "";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(paise / 100);
};

const setPurchaseResolving = (button, label) => {
  button.dataset.purchaseLabel = label;
  button.dataset.purchaseDefaultLabel = label;
  button.dataset.purchaseAccessState = "checking";
  button.classList.add("purchase-button", "purchase-button--resolving");
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = "Checking access…";
};

const generatedPurchaseButtons = (container, bookId) => {
  if (!container || !bookId) return [];
  return Array.from(container.querySelectorAll("[data-generated-purchase][data-purchase-book-id]"))
    .filter((button) => button.dataset.purchaseBookId === bookId);
};

const removeGeneratedPurchaseAction = (link, book) => {
  const container = purchaseContainerForLink(link);
  generatedPurchaseButtons(container, book?.id).forEach((button) => button.remove());
};

const ensureBookPurchaseControl = (link, book) => {
  if (!book?.id || !book.slug) return;

  const container = purchaseContainerForLink(link);
  if (!container) return;

  const button = Array.from(container.querySelectorAll('[data-purchase-type="book"]'))
    .find((item) => String(item.dataset.purchaseBookId || "") === String(book.id)
      || item.dataset.purchaseSlug === book.slug) || document.createElement("button");
  button.type = "button";
  button.className = container.classList.contains("card-actions")
    ? "button ghost purchase-button"
    : "button primary purchase-button";
  button.dataset.purchaseType = "book";
  button.dataset.purchaseBookId = book.id;
  button.dataset.purchaseSlug = book.slug;
  setPurchaseResolving(button, "Buy Book");

  if (!button.isConnected) link.insertAdjacentElement("afterend", button);
  window.dispatchEvent(new CustomEvent("greyveil:purchases-refresh-labels"));
};

const ensurePurchaseAction = (link, decision) => {
  const book = decision.book;
  if (!book?.id) return;

  const container = purchaseContainerForLink(link);
  if (!container) return;

  const matchingButtons = Array.from(container.querySelectorAll('[data-purchase-type="book"]'))
    .filter((button) => String(button.dataset.purchaseBookId || "") === String(book.id)
      || button.dataset.purchaseSlug === book.slug);
  const existing = matchingButtons[0];
  matchingButtons.slice(1).forEach((button) => {
    if (button.hasAttribute("data-generated-purchase") || button.hasAttribute("data-generated-upsell")) button.remove();
  });
  const button = existing || document.createElement("button");
  button.type = "button";
  button.className = container.classList.contains("card-actions")
    ? "button ghost purchase-button"
    : "button primary purchase-button";
  button.dataset.generatedPurchase = "";
  button.dataset.purchaseType = "book";
  button.dataset.purchaseBookId = book.id;
  const price = catalogPriceLabel(book.price_amount);
  if (!price) return;
  setPurchaseResolving(button, `Buy Book — ${price}`);

  if (!existing) {
    link.insertAdjacentElement("afterend", button);
  }
  window.dispatchEvent(new CustomEvent("greyveil:purchases-refresh-labels"));
};

const ensureUpsellButton = (container, { type, id, slug, label, priceAmount, style = "ghost" }) => {
  if (!container || !type || !id) return null;
  const price = catalogPriceLabel(priceAmount);
  if (!price) return null;
  const idKey = `purchase${type.charAt(0).toUpperCase()}${type.slice(1)}Id`;
  const existing = Array.from(container.querySelectorAll(`[data-purchase-type="${type}"]`))
    .find((button) => String(button.dataset[idKey] || "") === String(id)
      || (slug && button.dataset.purchaseSlug === slug));
  const button = existing || document.createElement("button");
  button.type = "button";
  button.className = `button ${style} purchase-button`;
  button.dataset.purchaseType = type;
  button.dataset[idKey] = id;
  if (slug) button.dataset.purchaseSlug = slug;
  setPurchaseResolving(button, `${label} — ${price}`);
  if (!existing) {
    button.dataset.generatedUpsell = "";
    container.append(button);
  }
  window.dispatchEvent(new CustomEvent("greyveil:purchases-refresh-labels"));
  return button;
};

const ensureDirectPurchaseOptions = (main, decision) => {
  if (!main || !decision?.hierarchy) return;
  const container = main.querySelector(".project-hero .button-row, .book-hero .button-row, .button-row");
  if (!container) return;
  const { collection, series, book } = decision.hierarchy;

  if (decision.target.kind === "book" && book?.id && !decision.publicReadable && !decision.canRead) {
    ensureUpsellButton(container, {
      type: "book", id: book.id, slug: book.slug,
      label: "Buy This Book", priceAmount: book.price_amount, style: "primary",
    });
  }
  if (decision.target.kind === "book" && decision.publicReadable) {
    container.querySelectorAll('[data-purchase-type="book"]').forEach((button) => button.remove());
  }
  if (["book", "series"].includes(decision.target.kind) && series?.id && !decision.canRead) {
    ensureUpsellButton(container, {
      type: "series", id: series.id, slug: series.slug,
      label: "Buy Full Series", priceAmount: series.price_amount,
    });
  }
  if (collection?.id && !decision.canRead) {
    ensureUpsellButton(container, {
      type: "collection", id: collection.id, slug: collection.slug,
      label: "Buy Full Collection", priceAmount: collection.price_amount,
    });
  }
};

const updateBookSurfaceState = (node, decision, access, context) => {
  if (!node || decision.target.kind !== "book" || !decision.book) return;

  const visibility = access.effectiveVisibilityForBookHierarchy(decision.hierarchy);
  const locked = visibility === "paid" && !decision.canRead;
  const readerLinks = [];
  const pdfLinks = [];
  const directPage = node.matches?.("main");

  if (node.matches?.("a[href*='/reader/'], a[href$='.pdf']")) readerLinks.push(node);
  node.querySelectorAll?.("a[href*='/reader/'], a[href$='.pdf']").forEach((link) => readerLinks.push(link));
  if (node.matches?.("a[href$='.pdf']")) pdfLinks.push(node);
  node.querySelectorAll?.("a[href$='.pdf']").forEach((link) => pdfLinks.push(link));

  readerLinks.forEach((link) => {
    const isPdf = link.matches("a[href$='.pdf']");
    if (locked) {
      lockReaderLink(link, context.user);
      const pageTarget = currentPageTarget();
      const belongsToDirectBookPage = pageTarget.kind === "book"
        && pageTarget.slug === decision.book.slug
        && link.closest("main") === directContentState.main;
      if (!isPdf && !directPage && !belongsToDirectBookPage) ensurePurchaseAction(link, decision);
      else if (!isPdf) removeGeneratedPurchaseAction(link, decision.book);
    } else {
      restoreLink(link);
      if (!isPdf) removeGeneratedPurchaseAction(link, decision.book);
    }
  });

  pdfLinks.forEach((link) => ensureBookPurchaseControl(link, decision.book));

  if (node.matches?.(".book-card")) {
    const status = node.querySelector("span");
    if (status) {
      if (!status.dataset.originalText) status.dataset.originalText = status.textContent;
      status.textContent = locked ? "Access required" : status.dataset.originalText;
    }
  }
};

const createContentLookup = (hierarchy, access, grants = [], paidOrders = [], accessPasses = [], passActivations = []) => {
  const currentGrantsByBookId = new Map();
  grants
    .filter((grant) => access.isGrantCurrent(grant))
    .forEach((grant) => {
      if (!currentGrantsByBookId.has(grant.book_id)) {
        currentGrantsByBookId.set(grant.book_id, grant);
      }
    });

  return {
    seriesBySlug: new Map(hierarchy.seriesItems.map((item) => [item.slug, item])),
    booksBySlug: new Map(hierarchy.books.map((item) => [item.slug, item])),
    collectionsBySlug: new Map(hierarchy.collections.map((item) => [item.slug, item])),
    collectionsByTitleSlug: new Map(hierarchy.collections.map((item) => [slugifyContent(item.title), item])),
    currentGrantsByBookId,
    paidOrders,
    accessPasses,
    passActivations,
  };
};

const contextFromAuthState = (access, authState) => {
  if (!authState) return null;

  return {
    user: authState.user,
    profile: authState.profile,
    role: authState.role || (authState.user ? "customer" : "guest"),
    isAdmin: access.isAdminRole(authState.role),
    displayName: access.displayNameFor(authState.user, authState.profile),
  };
};

const contentDecision = (target, hierarchy, access, context, lookup) => {
  if (target.kind === "collection") {
    const collection = lookup.collectionsBySlug.get(target.slug)
      || lookup.collectionsByTitleSlug.get(target.slug);
    const itemHierarchy = { collection };

    return {
      target,
      allowed: access.canDiscoverContent(itemHierarchy, context),
      collection,
      hierarchy: itemHierarchy,
    };
  }

  if (target.kind === "series") {
    const series = lookup.seriesBySlug.get(target.slug);
    const volume = access.volumeForSeries(series, hierarchy.volumes);
    const itemHierarchy = {
      collection: access.collectionForSeries(series, hierarchy.collections)
        || access.collectionForVolume(volume, hierarchy.collections),
      volume,
      series,
    };

    return {
      target,
      allowed: access.canDiscoverContent(itemHierarchy, context),
      series,
      hierarchy: itemHierarchy,
    };
  }

  if (target.kind === "book") {
    const book = lookup.booksBySlug.get(target.slug);
    const itemHierarchy = access.hierarchyForBook(book, hierarchy.seriesItems, hierarchy.collections, hierarchy.volumes);
    const publicReadable = Boolean(book)
      && access.visibilityForBook(book) === "public"
      && access.hierarchyIsComplete(itemHierarchy)
      && access.hierarchyIsActive(itemHierarchy);
    const allowed = publicReadable || access.canDiscoverContent(itemHierarchy, context);
    const currentGrant = book?.id ? lookup.currentGrantsByBookId.get(book.id) : null;
    const canRead = allowed
      ? access.canReadBook({
          ...itemHierarchy,
          grants: currentGrant ? [currentGrant] : [],
          paidOrders: lookup.paidOrders,
          accessPasses: lookup.accessPasses,
          passActivations: lookup.passActivations,
        }, context)
      : false;

    return {
      target,
      allowed,
      canRead,
      publicReadable,
      book,
      hierarchy: itemHierarchy,
    };
  }

  return { target, allowed: false };
};

const appendTextNode = (parent, tagName, text, className = "") => {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
};

const seriesCatalogCard = (series, hierarchy, access, mount, index) => {
  const volume = access.volumeForSeries(series, hierarchy.volumes);
  const collection = access.collectionForSeries(series, hierarchy.collections)
    || access.collectionForVolume(volume, hierarchy.collections);
  const card = document.createElement("a");
  card.className = `project-card rich-project-card tilt-card reveal visible${index ? ` delay-${Math.min(index, 2)}` : ""}`;
  card.href = access.seriesDetailPath(series);

  const imageWrap = document.createElement("div");
  imageWrap.className = "project-image-wrap";
  const image = document.createElement("img");
  image.src = access.seriesCoverPath(series);
  image.width = 1024;
  image.height = 1536;
  image.alt = `${series.title} series artwork`;
  image.loading = "lazy";
  image.decoding = "async";
  access.bindCoverFallback(image);
  imageWrap.append(image);
  card.append(imageWrap);
  appendTextNode(card, "span", "Available");

  if (mount.hasAttribute("data-catalog-hierarchy")) {
    const labels = [collection?.title, volume?.title, "Current Series"].filter(Boolean);
    const path = document.createElement("div");
    path.className = "project-hierarchy";
    path.setAttribute("aria-label", "Project hierarchy");
    labels.forEach((label) => appendTextNode(path, "span", label));
    card.append(path);
  }

  appendTextNode(card, "h3", series.title);
  appendTextNode(card, "p", series.description || `Explore the ${series.title} series.`);
  appendTextNode(card, "strong", "Enter Series");
  bindTiltCard(card);
  return card;
};

const bookCatalogCard = (decision, access, context, index) => {
  const { book, hierarchy } = decision;
  const detailPath = access.bookDetailPath(book, hierarchy.series);
  const readerPath = access.bookReaderPath(book, hierarchy.series);
  const accents = ["accent-amber", "accent-blue", "accent-lavender", "accent-emerald", "accent-gold"];
  const card = document.createElement("article");
  card.className = `book-card ${accents[index % accents.length]} reveal visible`;
  card.role = "link";
  card.tabIndex = 0;

  const openDetail = () => {
    if (detailPath) window.location.assign(detailPath);
  };
  card.addEventListener("click", (event) => {
    if (!event.target.closest("a, button")) openDetail();
  });
  card.addEventListener("keydown", (event) => {
    if (event.target === card && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openDetail();
    }
  });

  const cover = document.createElement("div");
  cover.className = "cover-slot";
  const image = document.createElement("img");
  image.className = "book-cover-image series-book-cover";
  image.src = access.bookCoverPath(book);
  image.width = 1024;
  image.height = 1536;
  image.alt = `${book.title} book cover`;
  image.loading = "lazy";
  image.decoding = "async";
  access.bindCoverFallback(image);
  cover.append(image);
  card.append(cover);
  appendTextNode(card, "span", "Available");

  const heading = document.createElement("h3");
  const detailLink = document.createElement("a");
  detailLink.href = detailPath;
  detailLink.textContent = book.title;
  heading.append(detailLink);
  card.append(heading);
  const bookNumber = Number(book.book_number);
  const position = Number.isFinite(bookNumber) ? `Book ${bookNumber}` : "A book";
  appendTextNode(card, "p", `${position} in ${hierarchy.series.title}.`);

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const preview = createAuthLink(detailPath, "Preview");
  const reader = createAuthLink(readerPath, "View Book");
  actions.append(preview, reader);
  card.append(actions);
  updateBookSurfaceState(card, decision, access, context);
  return card;
};

const renderCatalogJourney = (mount, decisions, access) => {
  if (!decisions.length) {
    showCatalogMessage(mount, "No reading journey is currently available.");
    return;
  }

  const first = decisions[0];
  const next = decisions[1];
  const { collection, volume, series } = first.hierarchy;
  const detailPathFor = (decision) => {
    if (!decision?.book) return "";
    const normalizeBookTitle = (value) => String(value || "")
      .normalize("NFKD")
      .replace(/[’‘']/g, "")
      .replace(/[^\\p{L}\\p{N}]+/gu, "")
      .toLowerCase();
    const title = normalizeBookTitle(decision.book.title);
    const matchingCard = Array.from(document.querySelectorAll(".book-card")).find((card) =>
      normalizeBookTitle(card.querySelector("h3")?.textContent) === title
    );
    const existingDetailLink = matchingCard?.querySelector("a[href*='books/']:not([href$='.pdf'])");
    if (existingDetailLink) return new URL(existingDetailLink.getAttribute("href"), window.location.href).pathname;
    return mount.hasAttribute("data-catalog-journey")
      ? `/projects/human-experience/books/${decision.book.slug}/`
      : access.bookDetailPath(decision.book, decision.hierarchy.series);
  };

  appendTextNode(mount, "p", "Reading Journey", "eyebrow");
  appendTextNode(mount, "h2", "Read in sequence.");

  const path = document.createElement("div");
  path.className = "journey-path";
  path.setAttribute("aria-label", "Reading hierarchy");
  [collection?.title, volume?.title, series?.title, "Current Book"]
    .filter(Boolean)
    .forEach((label) => appendTextNode(path, "span", label));

  const status = document.createElement("div");
  status.className = "journey-status";
  [
    ["Previous Book", "None"],
    ["Current Position", `Book 1 of ${decisions.length}`],
  ].forEach(([label, value]) => {
    const row = document.createElement("p");
    appendTextNode(row, "span", label);
    appendTextNode(row, "strong", value);
    status.append(row);
  });
  const nextRow = document.createElement("p");
  appendTextNode(nextRow, "span", "Next Book");
  if (next) {
    const nextLink = createAuthLink(detailPathFor(next), next.book.title);
    nextLink.className = "journey-next-link";
    nextRow.append(nextLink);
  } else {
    appendTextNode(nextRow, "strong", "Series complete");
  }
  status.append(nextRow);

  const actions = document.createElement("div");
  actions.className = "button-row";
  actions.append(createAuthLink(detailPathFor(first), "Begin Book 01", "button primary"));
  mount.replaceChildren(path, status, actions);
  mount.removeAttribute("aria-busy");
};

const renderCatalogSurfaces = (hierarchy, access, context, lookup) => {
  catalogMounts().forEach((mount) => {
    if (mount.hasAttribute("data-catalog-series")) {
      const collectionSlug = mount.dataset.catalogCollection || "";
      const visibleSeries = hierarchy.seriesItems.filter((series) => {
        const decision = contentDecision({ kind: "series", slug: series.slug }, hierarchy, access, context, lookup);
        if (!decision.allowed) return false;
        return !collectionSlug || decision.hierarchy.collection?.slug === collectionSlug;
      });
      if (!visibleSeries.length) {
        showCatalogMessage(mount, "No series are currently available.");
        return;
      }
      mount.replaceChildren(...visibleSeries.map((series, index) => seriesCatalogCard(series, hierarchy, access, mount, index)));
      mount.removeAttribute("aria-busy");
      return;
    }

    const seriesSlug = mount.dataset.catalogBooks || mount.dataset.catalogJourney || "";
    const visibleBooks = hierarchy.books
      .map((book) => contentDecision({ kind: "book", slug: book.slug }, hierarchy, access, context, lookup))
      .filter((decision) => decision.allowed && decision.hierarchy.series?.slug === seriesSlug);
    if (!visibleBooks.length) {
      showCatalogMessage(mount, "No books are currently available in this series.");
      return;
    }
    if (mount.hasAttribute("data-catalog-journey")) {
      mount.replaceChildren();
      renderCatalogJourney(mount, visibleBooks, access);
      return;
    }
    mount.replaceChildren(...visibleBooks.map((decision, index) => bookCatalogCard(decision, access, context, index)));
    mount.removeAttribute("aria-busy");
  });
};

const showCatalogUnavailable = () => {
  catalogMounts().forEach((mount) => showCatalogMessage(mount, "The catalog is temporarily unavailable."));
};

const initContentVisibilityFiltering = async (runId = contentVisibilityRun, authState = null) => {
  setAccessPending();
  const directTarget = suspendDirectContent();
  const records = collectContentSurfaceRecords();
  const mounts = catalogMounts();
  mounts.forEach(setCatalogMountPending);
  records.forEach(suspendRecord);

  // Public book details are informational; private reader content is authorized
  // separately by the Reader API.
  if (!records.length && !directTarget && !mounts.length) {
    setAccessResolved(runId);
    return;
  }

  try {
    const [accessModule, catalogConfig] = await Promise.all([
      import(localAssetUrl("content-access.js")),
      import(localAssetUrl("catalog-config.js")),
    ]);
    const access = { ...accessModule, ...catalogConfig };
    const snapshot = await withTimeout(
      access.getEntitlementSnapshot(),
      catalogLoadTimeoutMs,
      "The catalog request timed out."
    );
    const context = snapshot.context || contextFromAuthState(access, authState);
    const hierarchy = snapshot.hierarchy;
    const blockingError = hierarchy.errors.collections || hierarchy.errors.volumes || hierarchy.errors.series || hierarchy.errors.books;

    if (runId !== contentVisibilityRun) return;

    if (blockingError) {
      console.info("Content visibility filtering is waiting on Supabase hierarchy schema/RLS.", {
        collections: hierarchy.errors.collections?.message,
        volumes: hierarchy.errors.volumes?.message,
        series: hierarchy.errors.series?.message,
        books: hierarchy.errors.books?.message,
      });
      if (access.isAdminRole(context.role)) {
        records.forEach(attachRecord);
        restoreDirectContent();
      } else {
        records.forEach(detachRecord);
        if (directTarget) showUnavailableContent();
      }
      showCatalogUnavailable();
      setAccessResolved(runId);
      return;
    }

    const grants = snapshot.grants || [];
    const paidOrders = snapshot.paidOrders || [];
    const lookup = createContentLookup(
      hierarchy,
      access,
      grants,
      paidOrders,
      snapshot.accessPasses || [],
      snapshot.passActivations || []
    );

    if (runId !== contentVisibilityRun) return;

    renderCatalogSurfaces(hierarchy, access, context, lookup);

    records.forEach((record) => {
      const decision = contentDecision(record.target, hierarchy, access, context, lookup);

      if (decision.allowed) {
        attachRecord(record);
        updateBookSurfaceState(record.node, decision, access, context);
      } else {
        detachRecord(record);
      }
    });

    if (directTarget) {
      const decision = contentDecision(directTarget, hierarchy, access, context, lookup);
      if (decision.allowed) {
        restoreDirectContent();
        updateBookSurfaceState(directContentState.main, decision, access, context);
        ensureDirectPurchaseOptions(directContentState.main, decision);
      } else {
        showUnavailableContent();
      }
    }

    setAccessResolved(runId);
  } catch (error) {
    console.info("Content visibility filtering could not run.", {
      name: error?.name,
      message: error?.message,
      code: error?.code,
    });
    records.forEach(detachRecord);
    showCatalogUnavailable();
    if (directTarget) showUnavailableContent();
    setAccessResolved(runId);
  }
};

const refreshAuthAndContentVisibility = async (invalidateReason = '') => {
  contentVisibilityRun += 1;
  const runId = contentVisibilityRun;
  setAccessPending();
  if (invalidateReason) {
    const access = await import(localAssetUrl("content-access.js"));
    access.invalidateEntitlementSnapshot(invalidateReason);
  }
  const authState = await initAuthNavigation();
  await initContentVisibilityFiltering(runId, authState);
};

const bindAuthStateRefresh = async () => {
  try {
    const { supabase } = await import(new URL("supabase-client.js", mainScriptUrl).href);
    supabase.auth.onAuthStateChange((event) => {
      // The explicit startup refresh above already owns initial hydration.
      // Re-running it for Supabase's initial session notification duplicates
      // the catalog RPC and can race the first render.
      if (event === "INITIAL_SESSION") return;
      contentVisibilityRun += 1;
      setAccessPending();
      window.clearTimeout(authRefreshTimer);
      authRefreshTimer = window.setTimeout(() => refreshAuthAndContentVisibility("auth-change"), 0);
    });
  } catch (error) {
    console.info("Auth state listener could not be registered.", {
      name: error?.name,
      message: error?.message,
      code: error?.code,
    });
  }
};

refreshAuthAndContentVisibility();
bindAuthStateRefresh();
window.addEventListener("greyveil:purchase-complete", () => refreshAuthAndContentVisibility("purchase-complete"));
import(localAssetUrl("purchases.js?v=20261128")).catch((error) => {
  console.info("Checkout controls could not be initialized.", {
    name: error?.name,
    message: error?.message,
    code: error?.code,
  });
});
import(new URL("reviews.js", mainScriptUrl).href)
  .then((module) => module.initBookReviews())
  .catch(() => null);
import(new URL("announcements.js", mainScriptUrl).href)
  .then((module) => module.initAnnouncements())
  .catch(() => null);

document.querySelectorAll(".dropdown").forEach((dropdown) => {
  const trigger = dropdown.querySelector(".dropdown-trigger");
  if (!trigger) return;

  const setExpanded = (expanded) => {
    trigger.setAttribute("aria-expanded", String(expanded));
  };

  dropdown.addEventListener("focusin", () => setExpanded(true));
  dropdown.addEventListener("focusout", (event) => {
    if (!dropdown.contains(event.relatedTarget)) setExpanded(false);
  });
  dropdown.addEventListener("pointerenter", () => setExpanded(true));
  dropdown.addEventListener("pointerleave", () => setExpanded(false));
});

if (cursorGlow && finePointer && !reducedMotion) {
  document.addEventListener("pointermove", (event) => {
    cursorGlow.style.left = `${event.clientX}px`;
    cursorGlow.style.top = `${event.clientY}px`;
  });
}

document.querySelectorAll(".reveal").forEach((node) => node.classList.add("visible"));

document.querySelectorAll("[data-words]").forEach((line) => {
  const words = line.textContent.trim().split(/\s+/);
  line.textContent = "";
  words.forEach((word, index) => {
    const span = document.createElement("span");
    span.textContent = `${word} `;
    span.style.transitionDelay = `${index * 55}ms`;
    line.appendChild(span);
  });
});

const wordObserver = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (!entry.isIntersecting) return;
    entry.target.querySelectorAll("span").forEach((span) => span.classList.add("visible"));
  });
}, { threshold: .45 });
document.querySelectorAll("[data-words]").forEach((node) => wordObserver.observe(node));

function bindTiltCard(card) {
  if (!finePointer || reducedMotion) return;
  if (card.dataset.tiltBound) return;
  card.dataset.tiltBound = "true";
  card.addEventListener("pointermove", (event) => {
    const rect = card.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - .5;
    const y = (event.clientY - rect.top) / rect.height - .5;
    card.style.transform = `rotateX(${-y * 5}deg) rotateY(${x * 5}deg) translateY(-8px)`;
  });
  card.addEventListener("pointerleave", () => {
    card.style.transform = "";
  });
}

document.querySelectorAll(".tilt-card").forEach(bindTiltCard);

const feedbackForm = document.querySelector("[data-feedback-form]");

if (feedbackForm) {
  const params = new URLSearchParams(window.location.search);
  const loadFeedbackModule = () => import(new URL("feedback-submission.js", mainScriptUrl).href);
  const context = {
    collection: params.get("collection") || "The Human Paradox Collection",
    series: params.get("series") || "",
    book: params.get("book") || "",
  };
  const title = document.querySelector("[data-feedback-title]");
  const contextLine = document.querySelector("[data-feedback-context]");
  const status = document.querySelector("[data-feedback-status]");
  const formatContext = (value) => value.replace(/\s+-\s+/g, " \u2014 ");
  const setFeedbackStatus = (message = "", type = "") => {
    if (!status) return;
    status.textContent = message;
    status.dataset.status = type;
  };
  const setSubmitState = (button, busy) => {
    if (!button) return;
    if (!button.dataset.defaultLabel) button.dataset.defaultLabel = button.textContent;
    button.disabled = busy;
    button.textContent = busy ? "Sending feedback..." : button.dataset.defaultLabel;
  };
  const logFeedbackError = (error) => {
    console.error("Feedback submission failed", {
      name: error?.name,
      message: error?.message,
      code: error?.code,
      details: error?.details,
      hint: error?.hint,
      status: error?.status,
    });
  };

  Object.entries(context).forEach(([key, value]) => {
    const input = feedbackForm.elements[key];
    if (input) input.value = value;
  });

  if (title) title.textContent = "Share Your Feedback";
  if (contextLine) {
    const parts = [context.collection, context.series, context.book].filter(Boolean);
    contextLine.textContent = "";
    parts.forEach((part) => {
      const line = document.createElement("span");
      line.textContent = formatContext(part);
      contextLine.appendChild(line);
    });
  }

  feedbackForm.addEventListener("submit", async (event) => {
    event.preventDefault(); 
    
    const submitButton = feedbackForm.querySelector("button[type='submit']");
    if (feedbackForm.dataset.submitting === "true") return;

    if (!feedbackForm.checkValidity()) {
      setFeedbackStatus("Please complete the required fields.", "error");
      feedbackForm.reportValidity();
      return;
    }

    feedbackForm.dataset.submitting = "true";
    setSubmitState(submitButton, true);
    setFeedbackStatus("Sending feedback...", "info");

    try {
      const { clearFeedbackEntryFields, submitFeedback } = await loadFeedbackModule();
      await submitFeedback(feedbackForm);
      setFeedbackStatus("Thank you! Your feedback has been sent.", "success");
      clearFeedbackEntryFields(feedbackForm);
    } catch (error) {
      logFeedbackError(error);
      setFeedbackStatus("We could not save your feedback right now. Please try again.", "error");
    } finally {
      delete feedbackForm.dataset.submitting;
      setSubmitState(submitButton, false);
    }
  });
}
