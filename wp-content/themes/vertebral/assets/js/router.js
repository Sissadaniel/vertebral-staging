/* Vertebral · navegación sin recargar con el DOM.
 * Los enlaces internos no recargan la página: se pide el HTML de destino, se sustituye solo el <main> y la vista nueva entra con un
 * único fundido (CSS .sitio-main.entra). Si algo falla, se navega de forma normal. */
(function () {
  'use strict';
  var VTB = window.VTB;
  var quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // prefijo de la ruta cuando el sitio cuelga de una subcarpeta (staging estático en GitHub Pages); vacío en el sitio normal
  var BASE = (document.documentElement.getAttribute('data-base') || '').replace(/\/$/, '');
  var rp = function (p) { return BASE && p.indexOf(BASE) === 0 ? (p.slice(BASE.length) || '/') : p; };

  var cache = new Map(), limpiezas = [], navegando = false;
  var principal = function () { return document.querySelector('main.sitio-main'); };
  var tipoDe = function (m) { return m.classList.contains('pagina-inicio') ? 'inicio' : m.classList.contains('pagina-proyecto') ? 'proyecto' : m.classList.contains('pagina-listado') ? 'listado' : 'otra'; };

  function pedir(url) {
    var k = url.split('#')[0];
    if (!cache.has(k)) {
      cache.set(k, fetch(k, { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok || !/text\/html/.test(r.headers.get('content-type') || '')) { throw new Error('http ' + r.status); }
        return r.text();
      }).then(function (t) { return new DOMParser().parseFromString(t, 'text/html'); }));
    }
    return cache.get(k);
  }
  VTB.prefetch = function (url) { pedir(url).catch(function () { cache.delete(url.split('#')[0]); }); };

  function montar(raiz) { limpiezas = VTB.montar.map(function (f) { try { return f(raiz); } catch (e) { console.error(e); } }).filter(Boolean); }
  function desmontar() { limpiezas.forEach(function (f) { try { f(); } catch (e) { /* ignorar */ } }); limpiezas = []; }

  /* Accesibilidad: tras cambiar de vista se anuncia el título y el foco pasa al contenido nuevo; el menú marca la sección actual. */
  var anuncio = document.createElement('p');
  anuncio.className = 'sr-only'; anuncio.setAttribute('role', 'status'); anuncio.setAttribute('aria-live', 'polite');
  document.body.appendChild(anuncio);
  function anunciar(titulo, main) {
    anuncio.textContent = titulo;
    main.setAttribute('tabindex', '-1');
    main.focus({ preventScroll: true });
  }
  function marcarMenu() {
    document.querySelectorAll('header.top .wp-block-navigation a').forEach(function (a) {
      var u; try { u = new URL(a.href, location.href); } catch (e) { return; }
      var actual = rp(u.pathname) === rp(location.pathname) || (rp(u.pathname) !== '/' && rp(location.pathname).indexOf(rp(u.pathname)) === 0);
      var enHome = rp(location.pathname) === '/';
      if (rp(u.pathname) === '/proyectos/') { actual = /^\/(proyectos|tipologia|ubicacion)\//.test(rp(location.pathname)); }   // «Proyectos»: la lista, sus fichas y sus archivos de taxonomía
      else if (u.search === '?modo=fotos') { actual = (enHome && /[?&](modo=fotos|filtro=)/.test(location.search)) || /^\/(proyectos|tipologia|ubicacion)\//.test(rp(location.pathname)); }   // «Proyectos» del menú
      else if (/^\?filtro=/.test(u.search)) { actual = enHome && location.search === u.search; }
      if (actual) { a.setAttribute('aria-current', 'page'); } else { a.removeAttribute('aria-current'); }
    });
  }

  function enlaceInterno(a) {
    if (!a || !a.href || a.target === '_blank' || a.hasAttribute('download')) { return false; }
    if (a.closest('#wpadminbar, .wp-block-navigation__responsive-container-open, .wp-block-navigation__responsive-container-close')) { return false; }
    var u; try { u = new URL(a.href, location.href); } catch (e) { return false; }
    if (u.origin !== location.origin) { return false; }
    if (/^\/wp-(admin|login|json|content|includes)|\.(xml|pdf|zip|jpe?g|png|webp|gif|svg|mp4)$/i.test(rp(u.pathname))) { return false; }
    if (rp(u.pathname) === rp(location.pathname) && u.search === location.search && u.hash) { return false; }   // ancla en la misma página
    return true;
  }

  async function navegar(url, opts) {
    opts = opts || {};
    if (navegando) { return; }
    navegando = true;
    // recuerda dónde estabas (en un popstate la entrada actual ya es la de destino: no se toca)
    if (!opts.popstate) { try { history.replaceState(Object.assign({}, history.state, { y: window.scrollY }), '', location.href); } catch (e) { /* ignorar */ } }
    var anterior = principal(), tipoAnt = anterior ? tipoDe(anterior) : 'otra';
    var urlAnt = location.href, listaAnt = !!(anterior && anterior.querySelector('.campo.en-lista'));
    try {
      var doc = await pedir(url);
      var nuevo = doc.querySelector('main.sitio-main');
      if (!nuevo) { throw new Error('sin main'); }
      var tipoNue = tipoDe(nuevo);

      // lo que la vista siguiente necesita saber de la anterior (sin animación alguna)
      var proyectoActualId = null, imagenElegida = null;
      if (tipoAnt === 'proyecto') {
        var f = anterior.querySelector('.ficha'); proyectoActualId = f ? parseInt(f.dataset.proyecto, 10) : null;
        var ia = VTB.vistas.imagenActiva(anterior);
        if (ia && ia.naturalWidth) { imagenElegida = { id: proyectoActualId, src: ia.currentSrc || ia.src, ar: ia.naturalWidth / ia.naturalHeight }; }   // la imagen de la galería que quedó a la vista
      }
      if (tipoNue === 'inicio' && proyectoActualId) { VTB.volverA = proyectoActualId; }
      // al volver al inicio, la miniatura del proyecto pasa a mostrar la última imagen de la galería que se estaba viendo
      if (tipoNue === 'inicio' && imagenElegida) { VTB.fotoElegida = VTB.fotoElegida || {}; VTB.fotoElegida[imagenElegida.id] = { src: imagenElegida.src, ar: imagenElegida.ar }; }
      // «Vertebral» (la marca) y cualquier enlace al inicio sin parámetros abren el campo sin filtros; «atrás» conserva el que hubiera
      VTB.reiniciarFiltro = tipoNue === 'inicio' && !opts.popstate && !opts.regreso && !/[?&](filtro|modo)=/.test(new URL(url, location.href).search);
      // «Regresar» de la ficha: se recuerda la última vista que no era un proyecto (de ficha en ficha se conserva la primera)
      if (tipoNue === 'proyecto' && tipoAnt !== 'proyecto') { guardarOrigen({ url: urlAnt, lista: listaAnt }); }

      // CAMBIO DE DOM: la vista nueva entra con un único fundido (CSS .sitio-main.entra)
      desmontar();
      var inyectado = document.importNode(nuevo, true);
      if (!quieto) { inyectado.classList.add('entra'); inyectado.addEventListener('animationend', function () { inyectado.classList.remove('entra'); }, { once: true }); }
      anterior.replaceWith(inyectado);
      document.body.className = doc.body.className;
      document.title = doc.title;
      if (!opts.popstate && !opts.sinHistorial) { history.pushState({ vtb: 1 }, '', url); }
      // salto inmediato: con `scroll-behavior:smooth` en <html> la vista nueva se recorrería de abajo hacia arriba
      window.scrollTo({ top: opts.popstate && history.state && history.state.y && tipoNue !== 'proyecto' ? history.state.y : 0, left: 0, behavior: 'instant' });
      montar(inyectado);
      anunciar(doc.title, inyectado);
      marcarMenu();
      if (VTB.medirCabecera) { VTB.medirCabecera(); }
    } catch (err) {
      console.warn('Navegación normal:', err);
      location.href = url;
      return;
    } finally { navegando = false; }
  }
  VTB.navegar = navegar;

  /* ───────── «Regresar» (ficha) ───────── */
  function guardarOrigen(o) { VTB.origenFicha = o; try { sessionStorage.setItem('vtb-origen-ficha', JSON.stringify(o)); } catch (e) { /* sin almacenamiento */ } }
  function leerOrigen() {
    if (VTB.origenFicha) { return VTB.origenFicha; }
    try { var o = JSON.parse(sessionStorage.getItem('vtb-origen-ficha') || 'null'); if (o && o.url) { return o; } } catch (e) { /* nada */ }
    // carga directa de la ficha desde otra página del sitio (sin router): se usa la página de procedencia
    try { var ref = document.referrer && new URL(document.referrer); if (ref && ref.origin === location.origin && !/^\/proyectos\/[^/]+\/?$/.test(rp(ref.pathname))) { return { url: ref.href, lista: false }; } } catch (e) { /* nada */ }
    return null;
  }
  function regresar(a) {
    var o = leerOrigen();
    if (o && o.lista) { VTB.volverLista = true; }
    navegar(o ? o.url : a.href, { regreso: true });
  }

  /* ───────── Enlaces y botón «atrás» ───────── */
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) { return; }
    var a = e.target.closest && e.target.closest('a[href]');
    if (!enlaceInterno(a)) { return; }
    e.preventDefault();
    if (a.hasAttribute('data-regresar')) { regresar(a); return; }
    var menuAbierto = a.closest('.wp-block-navigation__responsive-container.is-menu-open');   // un enlace del menú lo cierra
    if (menuAbierto) { var cerrar = menuAbierto.querySelector('.wp-block-navigation__responsive-container-close'); if (cerrar) { cerrar.click(); } }
    var opts = {};
    navegar(a.href, opts);
  });
  document.addEventListener('pointerover', function (e) {                    // precarga al apuntar: la ficha llega antes del clic
    var a = e.target.closest && e.target.closest('a[href]');
    if (enlaceInterno(a)) { VTB.prefetch(a.href); }
  }, { passive: true });
  window.addEventListener('popstate', function () { navegar(location.href, { popstate: true }); });
  if ('scrollRestoration' in history) { history.scrollRestoration = 'manual'; }

  /* Primera carga */
  var estadoPrevio = history.state || {};                       // si se llega por «atrás» tras una recarga, la entrada ya trae su scroll
  history.replaceState(Object.assign({ vtb: 1 }, estadoPrevio), '', location.href);
  var m0 = principal();
  if (m0) {
    montar(m0); marcarMenu();
    var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (estadoPrevio.y && nav && nav.type === 'back_forward' && !m0.classList.contains('pagina-proyecto')) { window.scrollTo(0, estadoPrevio.y); }
  }
})();
