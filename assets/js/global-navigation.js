(() => {
  const logoPath = "/assets/images/greyveil-green-logo.jpeg?v=20261128";

  const ensureStyles = () => {
    const existing = [...document.querySelectorAll('link[rel="stylesheet"]')]
      .find((link) => link.href.includes("/assets/css/global-navigation.css"));
    if (existing) {
      if (!existing.href.includes("v=20261128")) existing.href = "/assets/css/global-navigation.css?v=20261128";
      return;
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/assets/css/global-navigation.css?v=20261128";
    document.head.append(link);
  };

  const ensureBrandMetadata = () => {
    const faviconPath = "/assets/images/greyveil-favicon-192.png";
    const icons = [...document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]')];
    const current = icons.find((icon) => icon.getAttribute("href") === faviconPath && icon.type === "image/png");
    icons.filter((icon) => icon !== current).forEach((icon) => icon.remove());
    if (!current) {
      const favicon = document.createElement("link");
      favicon.rel = "icon";
      favicon.type = "image/png";
      favicon.setAttribute("sizes", "192x192");
      favicon.href = faviconPath;
      document.head.append(favicon);
    }

    const setDefaultMeta = (selector, attribute, key, content) => {
      if (document.querySelector(selector)) return;
      const meta = document.createElement("meta");
      meta.setAttribute(attribute, key);
      meta.content = content;
      document.head.append(meta);
    };
    setDefaultMeta('meta[property="og:image"]', "property", "og:image", "https://greyveileditions.site/assets/images/greyveil-green-logo.jpeg");
    setDefaultMeta('meta[property="og:image:alt"]', "property", "og:image:alt", "Official green three-leaf Greyveil Editions logo");
    setDefaultMeta('meta[name="twitter:image"]', "name", "twitter:image", "https://greyveileditions.site/assets/images/greyveil-green-logo.jpeg");
    setDefaultMeta('meta[name="twitter:image:alt"]', "name", "twitter:image:alt", "Official green three-leaf Greyveil Editions logo");
    setDefaultMeta('meta[name="twitter:card"]', "name", "twitter:card", "summary_large_image");
  };

  const applyOfficialWordmark = () => {
    document.querySelectorAll(".gv-global-brand, .wordmark, .gv-brand").forEach((brand) => {
      const existing = brand.querySelector(".gv-global-logo");
      if (existing && existing.getAttribute("src") === logoPath) return;
      const logo = document.createElement("img");
      logo.className = "gv-global-logo";
      logo.src = logoPath;
      logo.alt = "Greyveil Editions";
      logo.width = 1364;
      logo.height = 768;
      brand.replaceChildren(logo);
    });

    document.querySelectorAll("footer .footer-brand-name").forEach((brand) => {
      const logo = document.createElement("img");
      logo.className = "gv-footer-logo";
      logo.src = logoPath;
      logo.alt = "Greyveil Editions";
      logo.width = 1364;
      logo.height = 768;
      brand.replaceChildren(logo);
    });

    document.querySelectorAll('footer a[href="/"]').forEach((brand) => {
      if (!/^greyveil(?:\s+editions)?$/i.test(brand.textContent.trim())) return;
      const logo = document.createElement("img");
      logo.className = "gv-footer-logo";
      logo.src = logoPath;
      logo.alt = "Greyveil Editions";
      logo.width = 1364;
      logo.height = 768;
      brand.replaceChildren(logo);
    });
  };

  const createSharedHeader = () => {
    if (document.querySelector(".gv-global-header")) return;
    const legacyHeader = document.querySelector(
      "header[data-header], header.gv-header, header.founder-page-header"
    );
    if (!legacyHeader) return;

    const header = document.createElement("header");
    header.className = "gv-global-header";
    header.innerHTML = `
      <a class="gv-global-brand" href="/" aria-label="Greyveil Editions, home">
        <img class="gv-global-logo" src="${logoPath}" alt="Greyveil Editions" width="156" height="42">
      </a>
      <button class="gv-global-toggle" type="button" aria-expanded="false"
        aria-controls="gv-primary-navigation" aria-label="Open navigation">Menu</button>
      <nav class="gv-global-nav" id="gv-primary-navigation" aria-label="Primary navigation"></nav>`;
    legacyHeader.replaceWith(header);
  };

  const setTheme = (theme) => {
    const resolved = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = resolved;
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.setAttribute("aria-pressed", String(resolved === "dark"));
      button.setAttribute("aria-label", `Switch to ${resolved === "dark" ? "light" : "dark"} theme`);
      button.textContent = resolved === "dark" ? "Light" : "Dark";
    });
    try {
      localStorage.setItem("greyveil-theme", resolved);
    } catch (error) {
      console.warn("Greyveil theme preference could not be saved.", error);
    }
  };

  const buildNavigation = () => {
    const links = [
      ["Home", "/"],
      ["Library", "/library/"],
      ["Explore", "/connect/discover/"],
      ["About", "/about/"],
      ["Founder", "/founder/"],
      ["Community", "/community/"],
      ["Contact", "/contact/"],
      ["My Account", "/account/"],
    ];
    document.querySelectorAll(".gv-global-nav, .site-header .primary-nav").forEach((nav) => {
      const fragment = document.createDocumentFragment();
      links.forEach(([label, href]) => {
        const link = document.createElement("a");
        link.href = href;
        link.textContent = label;
        fragment.append(link);
      });

      const search = document.createElement("form");
      search.className = "gv-header-search";
      search.action = "/library/";
      search.method = "get";
      search.setAttribute("role", "search");
      const input = document.createElement("input");
      input.type = "search";
      input.name = "q";
      input.placeholder = "Search books";
      input.setAttribute("aria-label", "Search books");
      search.append(input);
      const submit = document.createElement("button");
      submit.type = "submit";
      submit.textContent = "Search";
      search.append(submit);
      fragment.append(search);

      const cart = document.createElement("a");
      cart.className = "gv-header-cart";
      cart.href = "/cart/";
      cart.setAttribute("aria-label", "Shopping cart");
      cart.append(document.createTextNode("Cart "));
      const count = document.createElement("span");
      count.dataset.cartCount = "";
      count.textContent = "0";
      cart.append(count);
      fragment.append(cart);

      const theme = document.createElement("button");
      theme.type = "button";
      theme.className = "gv-theme-toggle";
      theme.dataset.themeToggle = "";
      theme.textContent = "Dark";
      theme.addEventListener("click", () => {
        setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
      });
      fragment.append(theme);
      nav.replaceChildren(fragment);
    });
  };

  const applyTheme = () => {
    let theme = "";
    try {
      theme = localStorage.getItem("greyveil-theme") || "";
    } catch (error) {
      console.warn("Greyveil theme preference could not be read.", error);
    }
    if (!theme) theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    setTheme(theme);
  };

  const renderPublicFooter = () => {
    if (/^\/admin(?:\/|$)/.test(window.location.pathname)) return;
    let footer = document.querySelector("body > footer");
    if (!footer) {
      footer = document.createElement("footer");
      document.body.append(footer);
    }
    footer.className = "gv-site-footer";
    footer.innerHTML = `
      <a class="gv-footer-brand" href="/" aria-label="Greyveil Editions, home">
        <img class="gv-footer-logo" src="${logoPath}" alt="Greyveil Editions" width="1364" height="768">
      </a>
      <p>Independent publishing on the human experience.</p>
      <nav aria-label="Footer navigation">
        <a href="/library/">Library</a><a href="/about/">About</a>
        <a href="/founder/">Founder</a><a href="/contact/">Contact</a>
        <a href="/privacy/">Privacy</a><a href="/terms/">Terms</a>
        <a href="/copyright/">Copyright</a><a href="/refund-policy/">Refunds</a>
      </nav>
      <small>© ${new Date().getFullYear()} Greyveil Editions. All rights reserved.</small>`;
  };

  ensureStyles();
  const ensureSanctuary = () => {
    if (!document.querySelector('script[data-greyveil-sanctuary]')) {
      const script = document.createElement('script');
      script.src = '/assets/js/theme-sanctuary.js?v=20261121.3';
      script.dataset.greyveilSanctuary = 'true';
      script.defer = true;
      document.head.append(script);
    }
  };
  ensureSanctuary();
  ensureBrandMetadata();
  createSharedHeader();
  applyOfficialWordmark();
  buildNavigation();
  applyTheme();
  renderPublicFooter();
  try {
    const savedCart = JSON.parse(localStorage.getItem("greyveil-cart") || "[]");
    document.querySelectorAll("[data-cart-count]").forEach((count) => {
      count.textContent = String(Array.isArray(savedCart) ? savedCart.length : 0);
    });
  } catch (error) {
    console.warn("Greyveil cart could not be read for the header.", error);
  }
  document.querySelectorAll(".site-header").forEach((header) => {
    const toggle = header.querySelector(".menu-toggle");
    const nav = header.querySelector(".primary-nav");
    if (!toggle || !nav || toggle.dataset.gvBound === "true") return;
    toggle.dataset.gvBound = "true";
    const setOpen = (open) => {
      nav.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
      toggle.textContent = open ? "Close" : "Menu";
    };
    toggle.addEventListener("click", () => setOpen(!nav.classList.contains("open")));
    nav.addEventListener("click", (event) => { if (event.target.closest("a")) setOpen(false); });
    document.addEventListener("pointerdown", (event) => { if (nav.classList.contains("open") && !header.contains(event.target)) setOpen(false); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && nav.classList.contains("open")) { setOpen(false); toggle.focus(); } });
    window.addEventListener("popstate", () => setOpen(false));
    window.addEventListener("hashchange", () => setOpen(false));
    window.addEventListener("pageshow", () => setOpen(false));
  });
  document.querySelectorAll(".gv-global-header").forEach((header) => {
    const toggle = header.querySelector(".gv-global-toggle");
    const nav = header.querySelector(".gv-global-nav");
    if (!toggle || !nav || toggle.dataset.bound === "true") return;
    toggle.dataset.bound = "true";
    const setOpen = (open) => {
      header.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
      toggle.textContent = open ? "Close" : "Menu";
    };
    toggle.addEventListener("click", () => setOpen(!header.classList.contains("is-open")));
    nav.addEventListener("click", (event) => {
      if (event.target.closest("a")) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && header.classList.contains("is-open")) {
        setOpen(false);
        toggle.focus();
      }
    });
    document.addEventListener("pointerdown", (event) => { if (header.classList.contains("is-open") && !header.contains(event.target)) setOpen(false); });
    window.addEventListener("popstate", () => setOpen(false));
    window.addEventListener("hashchange", () => setOpen(false));
    window.addEventListener("pageshow", () => setOpen(false));
    window.addEventListener("resize", () => {
      if (window.innerWidth > 1120) setOpen(false);
    }, { passive: true });
  });

  const applyCoverMarks = () => {
    document.querySelectorAll(".gv-cover-publisher-mark").forEach((mark) => mark.remove());
  };
  applyCoverMarks();
  new MutationObserver(applyCoverMarks).observe(document.body, { childList: true, subtree: true });
  import("/assets/js/site-account-nav.js").catch((error) => {
    console.info("Greyveil account navigation could not be initialized.", {
      name: error?.name, message: error?.message
    });
  });
  if (!/^\/admin(?:\/|$)/.test(window.location.pathname)) {
    import("/assets/js/storefront.js?v=book-list-prices-2").catch((error) => {
      console.error("Greyveil storefront could not be initialized.", error);
    });
  }
})();