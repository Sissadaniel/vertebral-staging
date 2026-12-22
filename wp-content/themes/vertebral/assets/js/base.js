/* Registro global: cada módulo de vista añade una función a VTB.montar; el router la llama con el <main> nuevo en cada
   navegación (y en la primera carga) y guarda la función de limpieza que devuelve. */
window.VTB = window.VTB || { montar: [], vistas: {} };

/* La cabecera cambia de alto según el ancho (la marca y el menú se parten en móvil): se mide en vez de suponerlo. */
(function () {
  var medir = function () {
    var h = document.querySelector('header.top');
    if (h) { document.documentElement.style.setProperty('--header-alto', Math.round(h.getBoundingClientRect().height) + 'px'); }
  };
  window.VTB.medirCabecera = medir;
  window.addEventListener('resize', medir);
  document.addEventListener('DOMContentLoaded', medir);
  window.addEventListener('load', medir);
  medir();
})();

/* Cabecera que se esconde al bajar y reaparece al subir. Se mide el desplazamiento acumulado (no cada evento) para ignorar
   temblores; arriba del todo siempre es visible, y se muestra al instante en cada navegación (el router salta al inicio). */
(function () {
  var raiz = document.documentElement, ultimo = window.scrollY, acum = 0, pend = false;
  var UMBRAL = 8;
  var cuando = function () {
    pend = false;
    var y = window.scrollY, d = y - ultimo; ultimo = y;
    raiz.classList.toggle('nav-scroll', y > 2);                   // con scroll el fondo de la cabecera es de color liso; la textura solo arriba del todo
    if (y < 80) { raiz.classList.remove('nav-oculta'); acum = 0; return; }
    if (d === 0) { return; }
    acum = (acum * d > 0) ? acum + d : d;                 // se reinicia al cambiar de sentido
    if (acum > UMBRAL) { if (!document.querySelector('.wp-block-navigation__responsive-container.is-menu-open')) { raiz.classList.add('nav-oculta'); } }
    else if (acum < -UMBRAL) { raiz.classList.remove('nav-oculta'); }
  };
  window.addEventListener('scroll', cuando, { passive: true });
  cuando();   // el cálculo es mínimo: sin rAF (que se pausa en pestañas ocultas)
  window.addEventListener('focusin', function (e) { if (e.target.closest && e.target.closest('header.top')) { raiz.classList.remove('nav-oculta'); } });
})();

/* «Filtros activos»: arriba del cajón de filtros, una píldora por cada filtro aplicado (home y listado). Quitarla = pulsar el
   filtro original (que ya sabe desmarcarse); se redibuja observando aria-pressed, así no depende de cómo guarde el estado cada vista. */
window.VTB.montar.push(function (raiz) {
  var sec = raiz.querySelector('[data-activos]');
  if (!sec) { return; }
  var lista = sec.querySelector('[data-activos-lista]');
  var origen = Array.prototype.slice.call(raiz.querySelectorAll('.filtro[data-grupo][aria-pressed]:not(.campo-rapido)'));
  var pintar = function () {
    var activos = origen.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; });
    lista.textContent = '';
    activos.forEach(function (b) {
      var n = b.cloneNode(true); var c = n.querySelector('.filtro-n'); if (c) { c.remove(); }
      var nombre = n.textContent.trim();
      var p = document.createElement('button');
      p.type = 'button'; p.className = 'filtro-activo';
      p.setAttribute('aria-label', 'Quitar filtro ' + nombre);
      p.innerHTML = '<span></span><i aria-hidden="true">&times;</i>';
      p.firstChild.textContent = nombre;
      p.addEventListener('click', function () { b.click(); });
      lista.appendChild(p);
    });
    sec.hidden = !activos.length;
    var bus = raiz.querySelector('[data-filtro-buscar]'), hayTexto = !!(bus && bus.value.trim());   // el buscador del cajón también cuenta para «Quitar filtros»
    var q = raiz.querySelector('[data-filtro-limpiar]'); if (q) { q.hidden = !activos.length && !hayTexto; }
  };
  var mo = new MutationObserver(pintar);
  origen.forEach(function (b) { mo.observe(b, { attributes: true, attributeFilter: ['aria-pressed'] }); });
  var busc = raiz.querySelector('[data-filtro-buscar]'); if (busc) { busc.addEventListener('input', pintar); }
  pintar();
  return function () { mo.disconnect(); };
});

/* Cursor propio: una cruz tipo CAD que sigue al puntero; sobre algo interactivo el cuadrito central se vuelve naranja. En campos de texto
   se oculta y vuelve el cursor de escritura. Solo con puntero fino
   (ratón/trackpad); en táctiles no existe. El cursor nativo se oculta con la clase html.cursor-propio. */
(function () {
  if (!window.matchMedia || !matchMedia('(hover:hover) and (pointer:fine)').matches) { return; }
  var pos = document.createElement('div'); pos.className = 'cursor-punto'; pos.setAttribute('aria-hidden', 'true');
  var dot = document.createElement('i'); pos.appendChild(dot);
  document.body.appendChild(pos);
  document.documentElement.classList.add('cursor-propio');
  var SEL = 'a,button,input,select,textarea,label,summary,[role="button"],[role="switch"],[role="tab"],[data-full],.campo-tile,.lista-foto,.pv-zona,.pv-seg,.campo-zoom';
  var TEXTO = 'textarea,input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="range"])';
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') { return; }
    pos.style.transform = 'translate3d(' + Math.round(e.clientX) + 'px,' + Math.round(e.clientY) + 'px,0)';
    pos.classList.add('visible');
    pos.classList.toggle('texto', !!(e.target && e.target.matches && e.target.matches(TEXTO)));
    var t = e.target && e.target.closest ? e.target.closest(SEL) : null;
    pos.classList.toggle('sobre', !!t && !t.disabled && t.getAttribute('aria-disabled') !== 'true');
  }, { passive: true });
  document.addEventListener('pointerleave', function () { pos.classList.remove('visible'); });
  document.documentElement.addEventListener('mouseleave', function () { pos.classList.remove('visible'); });
  window.addEventListener('pointerdown', function () { pos.classList.add('presion'); });
  window.addEventListener('pointerup', function () { pos.classList.remove('presion'); });
})();

/* Nosotros: el triángulo baja al final de la página y «Premios +» abre la columna de detalle (delegado: sirve tras navegar con el router). */
document.addEventListener('click', function (e) {
  var t = e.target.closest && e.target.closest('[data-abajo-total], [data-premios]');
  if (!t) { return; }
  if (t.hasAttribute('data-premios')) {
    var abierto = t.closest('.nos-premios-texto').classList.toggle('abierto');
    t.setAttribute('aria-expanded', abierto ? 'true' : 'false');
  } else {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
});

/* Nosotros · «nuestro estudio»: las flechas desplazan las 3 miniaturas visibles; una miniatura elegida pasa a la foto grande (delegado: sirve tras navegar con el router). */
document.addEventListener('click', function (e) {
  var sl = e.target.closest && e.target.closest('[data-nos-slider]');
  if (!sl) { return; }
  var n = parseInt(sl.getAttribute('data-n'), 10) || 0, lis = sl.querySelectorAll('.nos-mini');
  var paso = e.target.closest('[data-nos-paso]'), ver = e.target.closest('[data-nos-ver]');
  if (paso && n > 3) {
    var ini = (parseInt(sl.getAttribute('data-ini'), 10) || 0) + parseInt(paso.getAttribute('data-nos-paso'), 10);
    ini = ((ini % n) + n) % n; sl.setAttribute('data-ini', ini);
    lis.forEach(function (li) { var i = parseInt(li.getAttribute('data-i'), 10); li.classList.toggle('fuera', ((i - ini + n) % n) > 2); li.style.order = (i - ini + n) % n; });
  }
  if (ver) {
    var k = ver.getAttribute('data-nos-ver'), est = sl.closest('.nos-estudio');
    sl.querySelectorAll('[data-nos-ver]').forEach(function (b) { b.setAttribute('aria-pressed', b === ver ? 'true' : 'false'); });
    if (est) { est.querySelectorAll('.nos-grande-capa').forEach(function (c) { c.classList.toggle('activa', c.getAttribute('data-i') === k); }); }
  }
});
