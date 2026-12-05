
// TadeoAPI's YouTube GIFS v1.0.9 - content.js
const GIPHY_API_KEY = "";

const MENSAJE_EN =
  "TADEOAPI_CODE_403: Oops. This extension is not downloaded. " +
  "Please go to https://github.com/tadeoapi/tadeoapi-yt-gifs/releases " +
  "and select the latest. You don't have the extension so you don't see the gif.";
// "Botón" clicable para quien no tiene la extensión (YouTube autolinks URLs)
const BOTON_TXT = "[▶ Visualize the GIF without an extension]";

const MARKER_RE = /\[tadeogif:([a-zA-Z0-9]+)\]/;

// El marcador incluye el mensaje + botón + link directo al GIF en Giphy
const marcador = (id) =>
  `\n[tadeogif:${id}] ${MENSAJE_EN}\n${BOTON_TXT} → https://giphy.com/gifs/${id}`;

/* ==================== ALMACÉN LOCAL (favoritos + historial) ==================== */
let favoritos = [];   // [{id, title, previewUrl, gifUrl}]
let historial = [];   // últimos GIFs usados (fallback offline), máx 30

async function cargarAlmacen() {
  try {
    const r = await chrome.storage.local.get(["tao_favoritos", "tao_historial"]);
    favoritos = Array.isArray(r.tao_favoritos) ? r.tao_favoritos : [];
    historial = Array.isArray(r.tao_historial) ? r.tao_historial : [];
  } catch { favoritos = []; historial = []; }
}
function guardarAlmacen() {
  chrome.storage.local.set({ tao_favoritos: favoritos, tao_historial: historial });
}
const esFavorito = (id) => favoritos.some((f) => f.id === id);

function toggleFavorito(gif) {
  if (esFavorito(gif.id)) {
    favoritos = favoritos.filter((f) => f.id !== gif.id);
  } else {
    favoritos.unshift({
      id: gif.id,
      title: gif.title || "",
      previewUrl: gif.images?.fixed_width_small?.url || gif.images?.fixed_width?.url,
      gifUrl: gif.images?.fixed_width?.url,
    });
    if (favoritos.length > 100) favoritos.pop();
  }
  guardarAlmacen();
  return esFavorito(gif.id);
}

// Guardar en el historial cada GIF que el usuario efectivamente usa
function registrarUso(gif) {
  historial = historial.filter((g) => g.id !== gif.id);
  historial.unshift({
    id: gif.id,
    title: gif.title || "",
    previewUrl: gif.images?.fixed_width_small?.url || gif.images?.fixed_width?.url,
    gifUrl: gif.images?.fixed_width?.url,
  });
  if (historial.length > 30) historial.pop();
  guardarAlmacen();
}

let popup = null;
let modoOffline = false; // estado del toggle en la sesión actual del popup

/* ==================== BOTÓN GIF (debajo del input) ==================== */
function crearBoton(caja) {
  if (caja.querySelector(".tao-gif-btn")) return;
  const editor = caja.querySelector("#contenteditable-root");
  if (!editor) return;

  const btn = document.createElement("button");
  btn.className = "tao-gif-btn";
  btn.textContent = "GIF";
  btn.title = "Insertar GIF (TadeoAPI's YouTube GIFS)";
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    abrirPopup(btn, caja, editor);
  });

  const acciones = caja.querySelector("#submit-button")?.parentElement;
  const fila = document.createElement("div");
  fila.className = "tao-gif-btn-row";
  fila.appendChild(btn);
  if (acciones && acciones.parentElement) {
    acciones.parentElement.insertBefore(fila, acciones);
  } else {
    caja.appendChild(fila);
  }
}

/* ==================== POPUP: sidebar + toggle online/offline ==================== */
function abrirPopup(btn, caja, editor) {
  cerrarPopup();
  popup = document.createElement("div");
  popup.className = "tao-gif-popup";
  popup.innerHTML =
    `<div class="tao-gif-header">
       <span class="tao-gif-title">Elige un GIF</span>
       <label class="tao-gif-offline-toggle" title="Offline usa los últimos GIFs que usaste, sin conexión">
         <span>Offline</span>
         <span class="tao-gif-switch"><span class="tao-gif-knob"></span></span>
       </label>
       <button class="tao-gif-close">✕</button>
     </div>
     <div class="tao-gif-body">
       <div class="tao-gif-sidebar">
         <button class="tao-gif-tab tao-gif-tab-buscar activo">Buscar</button>
         <button class="tao-gif-tab tao-gif-tab-favs">★ Favoritos</button>
       </div>
       <div class="tao-gif-main">
         <div class="tao-gif-search"><input placeholder="Buscar en Giphy..." /></div>
         <div class="tao-gif-grid"></div>
         <div class="tao-gif-confirm" hidden>
           <img class="tao-gif-confirm-img" alt="" />
           <div class="tao-gif-confirm-txt">
             <strong>¿Usar este GIF?</strong>
             <span>Aparecerá debajo de tu comentario.</span>
           </div>
           <button class="tao-gif-use">Usar GIF</button>
           <button class="tao-gif-back">Volver</button>
         </div>
       </div>
     </div>`;
  document.body.appendChild(popup);

  const rect = btn.getBoundingClientRect();
  popup.style.top = `${Math.max(8, rect.top + window.scrollY - 460)}px`;
  popup.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 440))}px`;

  const input = popup.querySelector("input");
  const grid = popup.querySelector(".tao-gif-grid");
  const confirm = popup.querySelector(".tao-gif-confirm");
  const confirmImg = popup.querySelector(".tao-gif-confirm-img");
  const tabBuscar = popup.querySelector(".tao-gif-tab-buscar");
  const tabFavs = popup.querySelector(".tao-gif-tab-favs");
  const toggle = popup.querySelector(".tao-gif-offline-toggle");
  let gifElegido = null;
  let vista = "buscar";

  popup.querySelector(".tao-gif-close").onclick = cerrarPopup;

  /* ---- Toggle Online / Offline ---- */
  function pintarToggle() {
    toggle.classList.toggle("on", modoOffline);
  }
  toggle.addEventListener("click", () => {
    modoOffline = !modoOffline;
    pintarToggle();
    if (vista === "buscar") {
      modoOffline ? mostrarOffline() : buscar(input.value.trim());
    }
  });
  pintarToggle();

  function mostrarOffline() {
    grid.hidden = false;
    confirm.hidden = true;
    grid.innerHTML = "";
    if (!historial.length) {
      grid.innerHTML = `<div class="tao-gif-status">Modo Offline: aún no usaste ningún GIF.<br>Usa uno en modo Online y aparecerá aquí como fallback.</div>`;
      return;
    }
    historial.forEach((f) => {
      const gif = {
        id: f.id, title: f.title,
        images: { fixed_width_small: { url: f.previewUrl }, fixed_width: { url: f.gifUrl } },
      };
      grid.appendChild(crearItem(gif, () => {
        gifElegido = gif;
        grid.hidden = true;
        confirm.hidden = false;
        confirmImg.src = f.gifUrl;
      }));
    });
  }

  /* ---- Corazón favorito (hover, toggle) ---- */
  function crearCorazon(gif) {
    const fav = document.createElement("button");
    const pintar = () => {
      const activo = esFavorito(gif.id);
      fav.className = "tao-gif-heart" + (activo ? " activo" : "");
      fav.textContent = activo ? "♥" : "♡";
      fav.title = activo ? "Quitar de favoritos" : "Agregar a favoritos";
    };
    pintar();
    fav.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFavorito(gif);
      pintar();
    });
    return fav;
  }

  function crearItem(gif, alSeleccionar) {
    const wrap = document.createElement("div");
    wrap.className = "tao-gif-cell";
    const img = document.createElement("img");
    img.src = gif.images?.fixed_width_small?.url || gif.images?.fixed_width?.url;
    img.className = "tao-gif-item";
    img.title = gif.title || "GIF";
    img.addEventListener("click", alSeleccionar);
    wrap.appendChild(img);
    wrap.appendChild(crearCorazon(gif));
    return wrap;
  }

  /* ---- Vista Buscar: Online = Giphy / Offline = historial ---- */
  async function buscar(q) {
    vista = "buscar";
    tabBuscar.classList.add("activo");
    tabFavs.classList.remove("activo");

    if (modoOffline) { mostrarOffline(); return; } // offline: sin fetch, solo fallback

    grid.hidden = false;
    confirm.hidden = true;
    grid.innerHTML = `<div class="tao-gif-status">Cargando…</div>`;
    const url = q
      ? `https://api.giphy.com/v1/gifs/search?api_key=${GIPHY_API_KEY}&limit=24&rating=g&q=${encodeURIComponent(q)}`
      : `https://api.giphy.com/v1/gifs/trending?api_key=${GIPHY_API_KEY}&limit=24&rating=g`;
    try {
      const res = await fetch(url);
      const data = await res.json();
      grid.innerHTML = "";
      (data.data || []).forEach((gif) => {
        grid.appendChild(crearItem(gif, () => {
          gifElegido = gif;
          grid.hidden = true;
          confirm.hidden = false;
          confirmImg.src = gif.images.fixed_width.url;
        }));
      });
      if (!grid.children.length) grid.innerHTML = `<div class="tao-gif-status">Sin resultados</div>`;
    } catch {
      grid.innerHTML = `<div class="tao-gif-status">Error al conectar con Giphy</div>`;
    }
  }

  /* ---- Vista Favoritos ---- */
  function mostrarFavoritos() {
    vista = "favs";
    tabFavs.classList.add("activo");
    tabBuscar.classList.remove("activo");
    confirm.hidden = true;
    grid.hidden = false;
    grid.innerHTML = "";
    if (!favoritos.length) {
      grid.innerHTML = `<div class="tao-gif-status">Aún no tienes favoritos.<br>Pasa el mouse sobre un GIF y toca el ♡ para guardarlo aquí.</div>`;
      return;
    }
    favoritos.forEach((f) => {
      const gif = {
        id: f.id, title: f.title,
        images: { fixed_width_small: { url: f.previewUrl }, fixed_width: { url: f.gifUrl } },
      };
      grid.appendChild(crearItem(gif, () => {
        gifElegido = gif;
        grid.hidden = true;
        confirm.hidden = false;
        confirmImg.src = f.gifUrl;
      }));
    });
  }

  tabBuscar.onclick = () => buscar(input.value.trim());
  tabFavs.onclick = mostrarFavoritos;

  popup.querySelector(".tao-gif-use").onclick = () => {
    if (gifElegido) seleccionar(editor, gifElegido);
  };
  popup.querySelector(".tao-gif-back").onclick = () => {
    confirm.hidden = true;
    grid.hidden = false;
    if (vista === "favs") mostrarFavoritos();
    else modoOffline ? mostrarOffline() : buscar(input.value.trim());
  };

  let timer;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => buscar(input.value.trim()), 350);
  });
  input.focus();
  buscar("");
}

function cerrarPopup() {
  if (popup) { popup.remove(); popup = null; }
}

/* ==================== INSERCIÓN: marcador + botón-link + preview ==================== */
function seleccionar(editor, gif) {
  cerrarPopup();
  registrarUso(gif); // queda disponible como fallback offline

  const caja = editor.closest("ytd-comment-simplebox, ytd-commentbox");
  let preview = caja?.querySelector(".tao-gif-preview");
  if (caja && !preview) {
    preview = document.createElement("div");
    preview.className = "tao-gif-preview";
    caja.appendChild(preview);
  }
  if (preview) {
    preview.innerHTML = "";
    const img = document.createElement("img");
    img.src = gif.images.fixed_width.url;
    preview.appendChild(img);
  }

  editor.focus();
  document.execCommand("insertText", false, marcador(gif.id));
}

/* ==================== RENDER en comentarios publicados ==================== */
function iniciarObservadores() {
  new MutationObserver(() => {
    document.querySelectorAll("ytd-comment-simplebox, ytd-commentbox").forEach(crearBoton);
  }).observe(document.body, { childList: true, subtree: true });

  new MutationObserver(() => {
    document.querySelectorAll("ytd-comment-thread-renderer, ytd-comment-view-model").forEach((hilo) => {
      const texto = hilo.querySelector("#content-text");
      if (!texto) return;
      const m = texto.textContent.match(MARKER_RE);
      if (!m) return;

      // Ocultar TODO el bloque (mensaje + botón + link): con la extensión se ve el GIF
      const limpio = texto.textContent
        .replace(`\n${m[0]} ${MENSAJE_EN}\n${BOTON_TXT} → https://giphy.com/gifs/${m[1]}`, "")
        .replace(m[0], "")
        .trim();
      texto.textContent = limpio;

      if (!hilo.querySelector(".tao-gif-preview")) {
        fetch(`https://api.giphy.com/v1/gifs/${m[1]}?api_key=${GIPHY_API_KEY}`)
          .then((r) => r.json())
          .then((d) => {
            if (!d.data?.images) return;
            const prev = document.createElement("div");
            prev.className = "tao-gif-preview";
            const img = document.createElement("img");
            img.src = d.data.images.fixed_width.url;
            prev.appendChild(img);
            texto.parentElement.appendChild(prev);
          })
          .catch(() => {});
      }
    });
  }).observe(document.body, { childList: true, subtree: true });
}

cargarAlmacen().then(iniciarObservadores);
