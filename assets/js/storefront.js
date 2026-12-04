import { supabase } from "./supabase-client.js";
import { formatCurrency } from "./commerce.js";

const CART_KEY = "greyveil-cart";
const SERIES_ORDER = [
  "The Human Mind",
  "The Human Paradox",
  "The Human Fiction",
  "The Human Experience",
];
const SERIES_PATHS = {
  "The Human Experience": "human-experience",
  "The Human Mind": "human-mind",
  "The Human Fiction": "human-fiction",
  "The Human Paradox": "human-paradox",
};
const FEATURED_TITLES = [
  "The Person Who Was Tired of Being Strong",
  "The Last Shift",
  "The Fiction of Awareness",
  "The Paradox of Awareness",
];
const SPECIAL_SLUGS = {
  "The Last Shift — Part II": "the-last-shift-ii",
  "The Fiction of the Human": "the-fiction-of-human",
};
const DETAIL_ROUTE_SLUGS = {
  "The People We Couldn't Save": "the-people-we-couldn-t-save",
};
const hasPurchaseControls = document.body.dataset.storePage === "cart"
  || /^\/projects\/[^/]+\/books\/[^/]+(?:\.html|\/)$/.test(location.pathname);
const purchaseControlsReady = hasPurchaseControls
  ? import("/assets/js/purchases.js?v=20261128").catch((error) => {
    console.error("Greyveil purchase controls could not be initialized.", error);
    throw error;
  })
  : Promise.resolve();

const slugFor = (book) => SPECIAL_SLUGS[book.title] || book.title.toLowerCase()
  .replace(/[’']/g, "")
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-|-$/g, "");

const detailPathFor = (book) => {
  const seriesPath = SERIES_PATHS[book.series];
  if (!seriesPath) throw new Error(`Unknown Greyveil collection for "${book.title}".`);
  const slug = DETAIL_ROUTE_SLUGS[book.title] || slugFor(book);
  return book.series === "The Human Experience"
    ? `/projects/${seriesPath}/books/${slug}/`
    : `/projects/${seriesPath}/books/${slug}.html`;
};

const coverPathFor = (book) => `/assets/books/${slugFor(book)}/cover/front-cover.png`;
const sortBooks = (books) => [...books].sort((a, b) => {
  const seriesDelta = SERIES_ORDER.indexOf(a.series) - SERIES_ORDER.indexOf(b.series);
  if (seriesDelta) return seriesDelta;
  return Number(a.series_book_number) - Number(b.series_book_number);
});

const readCatalogue = async () => {
  const response = await fetch("/catalogue.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(`The Greyveil catalogue could not be loaded (${response.status}).`);
  const catalogue = await response.json();
  if (!Array.isArray(catalogue.books) || catalogue.books.length !== 24) {
    throw new Error("The Greyveil catalogue must contain all 24 books.");
  }
  return sortBooks(catalogue.books);
};

// Approved list prices for books whose checkout is closed.
const LIST_PRICES = Object.freeze({
  "the-last-shift": 14900,
  "the-last-shift-ii": 22900,
  "the-quiet-i-started-living-with": 19900,
  "the-loop-within": 19900,
  "when-understanding-begins": 14900,
  "the-paradox-of-awareness": 22900,
  "the-paradox-of-explanation": 19900,
  "the-end-of-interpretation": 22900,
  "the-paradox-of-reality": 22900,
  "the-paradox-of-stillness": 19900,
  "the-fiction-of-awareness": 22900,
  "the-fiction-of-meaning": 19900,
  "the-fiction-of-becoming": 19900,
  "the-fiction-of-human": 22900,
  "the-person-who-was-tired-of-being-strong": 14900,
  "the-world-we-thought-we-saw": 19900,
  "an-unknown-part-of-life": 22900,
  "the-people-we-couldnt-save": 22900,
  "between-birth-and-death": 19900,
  "the-things-we-did-right-and-still-lost": 19900,
  "the-life-we-forgot-while-building-a-life": 19900,
  "the-world-that-never-leaves-us-alone": 19900,
  "the-distance-between-two-minds": 22900,
  "the-enough-that-never-arrived": 19900,
});

const withCurrentPrices = async (books) => {
  const { data, error } = await supabase.rpc("greyveil_public_catalog");
  if (error) console.info("Greyveil public catalogue price lookup failed.", { code: error.code });
  const records = new Map((Array.isArray(data?.books) ? data.books : []).map((item) => [item.slug, item]));
  return books.map((book) => {
    const slug = slugFor(book);
    const record = records.get(slug) || records.get(DETAIL_ROUTE_SLUGS[book.title])
      || (slug === "the-fiction-of-human" ? records.get("the-fiction-of-the-human") : null);
    const amount = Number(record?.price_amount);
    const confirmed = Number.isInteger(amount) && amount > 0;
    return {
      ...book,
      currentPrice: confirmed ? amount : LIST_PRICES[slug] ?? null,
      purchasable: confirmed && record.visibility === "paid" && record.is_active !== false,
    };
  });
};

const element = (tag, className = "", text = "") => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

const link = (href, className, text) => {
  const node = element("a", className, text);
  node.href = href;
  return node;
};

const button = (label, className = "store-button") => {
  const node = element("button", className, label);
  node.type = "button";
  return node;
};

const readCart = () => {
  try {
    const value = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    return Array.isArray(value) ? [...new Set(value.filter((slug) => typeof slug === "string"))] : [];
  } catch (error) {
    console.error("Greyveil cart could not be read.", error);
    return [];
  }
};

const updateCartCount = (cart) => {
  document.querySelectorAll("[data-cart-count]").forEach((node) => {
    node.textContent = String(cart.length);
  });
};

const saveCart = (cart) => {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    updateCartCount(cart);
    window.dispatchEvent(new CustomEvent("greyveil:cart-updated", { detail: { count: cart.length } }));
    return true;
  } catch (error) {
    console.error("Greyveil cart could not be saved.", error);
    return false;
  }
};

const addToCart = (book) => {
  const cart = readCart();
  const slug = slugFor(book);
  if (!cart.includes(slug)) cart.push(slug);
  return saveCart(cart);
};

const makeBookCard = (book, { actions = true } = {}) => {
  const card = element("article", "store-book-card");
  const imageLink = link(detailPathFor(book), "", "");
  const cover = element("img", "store-book-cover");
  cover.src = coverPathFor(book);
  cover.alt = `${book.title} cover`;
  cover.loading = "lazy";
  cover.addEventListener("error", () => {
    cover.remove();
    card.dataset.coverUnavailable = "true";
  }, { once: true });
  imageLink.append(cover);
  const titleLink = link(detailPathFor(book), "", "");
  const series = element("span", "store-book-series", book.series);
  const title = element("h3", "", book.title);
  const question = element("p", "store-book-question", book.core_question || "");
  const price = element("p", "store-book-price",
    book.currentPrice ? formatCurrency(book.currentPrice) : "Price unavailable");
  if (!book.currentPrice) price.dataset.status = "error";
  card.append(imageLink, series, titleLink, question, price);
  titleLink.append(title);
  if (actions) {
    const group = element("div", "store-book-actions");
    group.append(link(detailPathFor(book), "store-button", "View details"));
    const add = button(book.purchasable ? "Add to cart" : "Not on sale");
    add.disabled = !book.purchasable;
    add.dataset.cartAdd = slugFor(book);
    add.addEventListener("click", () => {
      const saved = addToCart(book);
      const status = card.querySelector("[data-cart-status]") || element("span", "store-status");
      status.dataset.cartStatus = "";
      status.setAttribute("role", "status");
      status.textContent = saved ? `${book.title} added to cart.` : "Cart could not be saved in this browser.";
      status.dataset.status = saved ? "success" : "error";
      if (!status.isConnected) group.append(status);
    });
    group.append(add);
    card.append(group);
  }
  return card;
};

const renderFeatured = async () => {
  const host = document.querySelector("[data-featured-books]");
  if (!host) return;
  try {
    const books = await withCurrentPrices(await readCatalogue());
    const featured = FEATURED_TITLES.map((title) => books.find((book) => book.title === title));
    if (featured.some((book) => !book)) throw new Error("A featured title is missing from the catalogue.");
    host.replaceChildren(...featured.map((book) => makeBookCard(book)));
  } catch (error) {
    console.error("Featured books could not be rendered.", error);
    host.replaceChildren(element("p", "store-status", "The featured books are temporarily unavailable."));
  }
};

const renderLibrary = async () => {
  const host = document.querySelector("[data-library-books]");
  if (!host) return;
  const input = document.querySelector("[data-library-search]");
  try {
    const books = await withCurrentPrices(await readCatalogue());
    const render = () => {
      const query = (input?.value || new URLSearchParams(location.search).get("q") || "").trim().toLocaleLowerCase();
      const filtered = books.filter((book) => `${book.title} ${book.series} ${book.core_question} ${book.key_topics}`
        .toLocaleLowerCase().includes(query));
      const groups = SERIES_ORDER.map((series) => {
        const titles = filtered.filter((book) => book.series === series);
        if (!titles.length) return null;
        const section = element("section", "store-collection-group");
        const heading = element("h2", "", series);
        const grid = element("div", "store-book-grid");
        grid.append(...titles.map((book) => makeBookCard(book)));
        section.append(heading, grid);
        return section;
      }).filter(Boolean);
      host.replaceChildren(...(groups.length ? groups : [element("p", "store-status", "No books match that search.")]));
      const count = document.querySelector("[data-library-count]");
      if (count) count.textContent = `${filtered.length} of 24 books`;
    };
    if (input) {
      input.value = new URLSearchParams(location.search).get("q") || "";
      input.addEventListener("input", render);
    }
    render();
  } catch (error) {
    console.error("The book library could not be rendered.", error);
    host.replaceChildren(element("p", "store-status", "The library is temporarily unavailable."));
  }
};

const renderCart = async () => {
  const host = document.querySelector("[data-cart-items]");
  if (!host) return;
  const status = document.querySelector("[data-cart-status]");
  try {
    const books = await readCatalogue();
    const bySlug = new Map(books.map((book) => [slugFor(book), book]));
    const render = async () => {
      const items = readCart().map((slug) => bySlug.get(slug)).filter(Boolean);
      updateCartCount(items);
      if (!items.length) {
        host.replaceChildren(element("p", "store-status", "Your cart is empty."));
        return;
      }
      const priceResult = await supabase.from("books")
        .select("slug, price_amount, visibility, is_active")
        .in("slug", items.map(slugFor));
      const priceBySlug = new Map((priceResult.data || []).map((item) => [item.slug, item]));
      if (priceResult.error) {
        console.error("Greyveil cart pricing could not be loaded.", priceResult.error);
        if (status) {
          status.textContent = "Current prices could not be confirmed from Greyveil's catalogue. Checkout remains subject to secure server-side validation.";
          status.dataset.status = "error";
        }
      } else if (status) {
        status.textContent = "Each item is checked and purchased separately through secure checkout.";
        status.dataset.status = "info";
      }
      const list = element("div", "store-cart-list");
      items.forEach((book) => {
        const item = element("article", "store-cart-item");
        const cover = element("img");
        cover.src = coverPathFor(book);
        cover.alt = `${book.title} cover`;
        cover.loading = "lazy";
        const details = element("div");
        details.append(element("h2", "", book.title), element("p", "", book.series));
        const priceRecord = priceBySlug.get(slugFor(book));
        if (Number.isInteger(Number(priceRecord?.price_amount)) && Number(priceRecord.price_amount) > 0) {
          details.append(element("p", "store-book-price", formatCurrency(priceRecord.price_amount)));
        } else {
          details.append(element("p", "store-book-price", "Price unavailable"));
        }
        const actions = element("div", "store-cart-actions");
        actions.append(link(detailPathFor(book), "store-button", "Product details"));
        const buy = button("Buy now", "store-button store-button--primary");
        buy.dataset.purchaseType = "book";
        buy.dataset.purchaseSlug = slugFor(book);
        buy.dataset.purchaseLabel = "Buy now";
        actions.append(buy);
        const remove = button("Remove", "store-button");
        remove.addEventListener("click", async () => {
          saveCart(readCart().filter((slug) => slug !== slugFor(book)));
          await render();
        });
        actions.append(remove);
        item.append(cover, details, actions);
        list.append(item);
      });
      host.replaceChildren(list);
      await purchaseControlsReady;
      window.dispatchEvent(new CustomEvent("greyveil:purchases-refresh-labels"));
    };
    await render();
    window.addEventListener("greyveil:cart-updated", render);
  } catch (error) {
    console.error("The Greyveil cart could not be rendered.", error);
    host.replaceChildren(element("p", "store-status", "The cart is unavailable in this browser."));
  }
};

const seriesPageFor = (book) => {
  const collection = SERIES_PATHS[book.series];
  if (collection !== "human-experience") return `/projects/${collection}/`;
  const number = Number(book.series_book_number);
  const series = number <= 4 ? "inner-experience" : number <= 7 ? "lived-experience" : "expanded-experience";
  return `/projects/${collection}/${series}/`;
};

const renderBookNavigation = (content, product, catalogue) => {
  if (content.querySelector("[data-book-navigation]")) return;
  const seriesPath = seriesPageFor(product);
  const books = catalogue.filter((book) => seriesPageFor(book) === seriesPath);
  const index = books.indexOf(product);
  const nav = element("nav", "button-row");
  nav.dataset.bookNavigation = "";
  nav.setAttribute("aria-label", "Book navigation");
  nav.append(link(`/read-pdf/?book=${encodeURIComponent(slugFor(product))}`, "button primary", "Read PDF"));
  nav.append(link(seriesPath, "button ghost", "Back to Series"));
  if (books[index - 1]) nav.append(link(detailPathFor(books[index - 1]), "button ghost", "Previous Book"));
  if (books[index + 1]) nav.append(link(detailPathFor(books[index + 1]), "button ghost", "Next Book"));
  content.querySelector("h1")?.after(nav);
  const journey = content.querySelector(".book-position-grid");
  if (journey) journey.after(nav.cloneNode(true));
};

const renderProductActions = async () => {
  if (!/^\/projects\/[^/]+\/books\/[^/]+(?:\.html|\/)$/.test(location.pathname)) return;
  let catalogue;
  try {
    catalogue = await readCatalogue();
  } catch (error) {
    console.error("Product details could not be matched to the Greyveil catalogue.", error);
    return;
  }
  const product = catalogue.find((book) => detailPathFor(book) === location.pathname ||
    `/projects/${SERIES_PATHS[book.series]}/books/${slugFor(book)}/` === location.pathname);
  if (!product) return;
  const content = document.querySelector("main");
  if (!content) return;
  const hero = content.querySelector(".book-hero");
  const copy = hero?.querySelector("h1")?.parentElement;
  if (hero && copy && copy.parentElement === hero) {
    hero.dataset.responsiveBookHero = "";
    copy.dataset.bookHeroCopy = "";
    if (!hero.querySelector(".store-detail-cover")) {
      const cover = element("img", "store-detail-cover");
      cover.src = coverPathFor(product);
      cover.alt = `${product.title} cover`;
      cover.width = 320;
      cover.height = 480;
      cover.addEventListener("error", () => cover.remove(), { once: true });
      hero.prepend(cover);
    }
  }
  renderBookNavigation(content, product, catalogue);
  if (content.querySelector("[data-product-commerce]")) return;
  const actions = element("section", "store-product-actions");
  actions.dataset.productCommerce = "";
  actions.setAttribute("aria-label", "Purchase this book");
  const price = element("p", "store-product-price", "Checking current price…");
  price.dataset.productPrice = "";
  const buy = button("Buy now", "store-button store-button--primary");
  buy.dataset.purchaseType = "book";
  buy.dataset.purchaseSlug = slugFor(product);
  buy.dataset.purchaseLabel = "Buy now";
  const add = button("Add to cart");
  add.dataset.cartAdd = slugFor(product);
  const status = element("span", "store-status");
  status.dataset.productPurchaseStatus = "";
  status.setAttribute("role", "status");
  buy.hidden = true;
  add.hidden = true;
  actions.append(price, buy, add, status);
  if (copy) copy.append(actions);
  else content.prepend(actions);

  add.addEventListener("click", () => {
    const saved = addToCart(product);
    status.textContent = saved ? `${product.title} added to cart.` : "Cart could not be saved in this browser.";
    status.dataset.status = saved ? "success" : "error";
  });
  const [priced] = await withCurrentPrices([product]);
  price.textContent = priced.currentPrice ? formatCurrency(priced.currentPrice) : "Price unavailable";
  buy.hidden = !priced.purchasable;
  add.hidden = !priced.purchasable;
  buy.disabled = !priced.purchasable;
  add.disabled = !priced.purchasable;
  if (!priced.purchasable) status.textContent = "Not on sale";
  await purchaseControlsReady;
  window.dispatchEvent(new CustomEvent("greyveil:purchases-refresh-labels"));
};

updateCartCount(readCart());
renderFeatured();
renderLibrary();
renderCart();
renderProductActions();
