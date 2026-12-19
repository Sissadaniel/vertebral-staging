/* Vertebral · pop-up de video: los enlaces a[data-video] (YouTube / Vimeo) se reproducen en una ventana sobre la página.
 * Un solo oyente delegado en document: sirve también tras las navegaciones del router. Sin JS, el enlace abre el video en otra pestaña. */
(function () {
  'use strict';
  var abierto = null;

  function embebido(url) {
    var m = String(url).match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/i);
    if (m) { return 'https://www.youtube-nocookie.com/embed/' + m[1] + '?autoplay=1&rel=0'; }
    m = String(url).match(/vimeo\.com\/(?:video\/)?(\d+)/i);
    if (m) { return 'https://player.vimeo.com/video/' + m[1] + '?autoplay=1'; }
    return null;
  }

  function cerrar() {
    if (!abierto) { return; }
    var a = abierto; abierto = null;
    document.removeEventListener('keydown', a.teclas, true);
    document.body.classList.remove('video-abierto');
    a.el.classList.remove('visible'); var vid = a.el.querySelector('video'); if (vid) { vid.pause(); }
    setTimeout(function () { a.el.remove(); }, 260);   // el iframe se destruye: el video deja de sonar
    if (a.disparador && a.disparador.focus) { a.disparador.focus({ preventScroll: true }); }
  }

  function abrir(enlace) {
    var href = enlace.getAttribute('href'), src = embebido(href), archivo = /\.(mp4|webm|mov)(\?|$)/i.test(href || '');
    if (!src && !archivo) { return false; }
    cerrar();
    var el = document.createElement('div');
    el.className = 'video-pop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', (enlace.getAttribute('data-titulo') || enlace.textContent || 'Video').trim());
    el.innerHTML = '<div class="video-pop-marco"><button type="button" class="video-pop-cerrar">Cerrar</button>' +
      '<div class="video-pop-pantalla">' + (archivo
        ? '<video src="' + href.replace(/"/g, '&quot;') + '" controls autoplay playsinline></video>'
        : '<iframe src="' + src + '" title="" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>') + '</div></div>';
    document.body.appendChild(el); document.body.classList.add('video-abierto');
    var teclas = function (e) { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } };
    document.addEventListener('keydown', teclas, true);
    el.addEventListener('click', function (e) { if (e.target === el || e.target.closest('.video-pop-cerrar')) { cerrar(); } });
    abierto = { el: el, teclas: teclas, disparador: enlace };
    requestAnimationFrame(function () { el.classList.add('visible'); el.querySelector('.video-pop-cerrar').focus({ preventScroll: true }); });
    return true;
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-video]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) { return; }
    if (abrir(a)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
})();

/* Prensa · noticias: al pasar el cursor aparece la columna de detalle; el clic la fija y otro clic la suelta.
 * En móvil el clic abre el texto debajo. Todo delegado: sigue funcionando tras las navegaciones del router. */
(function () {
  'use strict';
  var ancho = window.matchMedia('(min-width: 900px)');
  function mostrar(item) {
    var sec = item.closest('.pr-noticias'), panel = sec.querySelector('.pr-noticias-panel');
    if (sec._activa === item) { return; }
    sec._activa = item;
    sec.querySelectorAll('.pr-noticia').forEach(function (n) { n.classList.toggle('activa', n === item); });
    panel.textContent = '';
    if (item) { [].forEach.call(item.querySelector('.pr-noticia-cuerpo').children, function (c) { panel.appendChild(c.cloneNode(true)); }); }
  }
  function fijar(item, abrir) {
    var sec = item.closest('.pr-noticias');
    sec.querySelectorAll('.pr-noticia').forEach(function (n) {
      var on = abrir && n === item;
      n.classList.toggle('abierta', on); n.querySelector('.pr-noticia-cab').setAttribute('aria-expanded', on ? 'true' : 'false');
    });
    sec._fija = abrir ? item : null;
    if (abrir) { mostrar(item); }
  }
  document.addEventListener('pointerover', function (e) {
    var cab = e.target.closest && e.target.closest('.pr-noticia-cab');
    if (!cab || !ancho.matches || e.pointerType === 'touch') { return; }
    mostrar(cab.parentNode);
  });
  document.addEventListener('pointerout', function (e) {   // al salir de la lista vuelve la fijada (o nada)
    var lista = e.target.closest && e.target.closest('.pr-noticias-rejilla');
    if (!lista || lista.contains(e.relatedTarget) || !ancho.matches) { return; }
    mostrar(lista.closest('.pr-noticias')._fija || null);
  });
  document.addEventListener('focusin', function (e) {
    var cab = e.target.closest && e.target.closest('.pr-noticia-cab');
    if (cab && ancho.matches) { mostrar(cab.parentNode); }
  });
  document.addEventListener('click', function (e) {
    var cab = e.target.closest && e.target.closest('.pr-noticia-cab');
    if (!cab) { return; }
    var item = cab.parentNode;
    fijar(item, !item.classList.contains('abierta'));
  });

  /* enlace a una noticia (/prensa/#noticia-ID, p. ej. una URL antigua): se abre y se lleva a la vista */
  if (window.VTB && VTB.montar) {
    VTB.montar.push(function (raiz) {
      if (!raiz.querySelector || !raiz.querySelector('.pr-noticias')) { return; }
      var t = setTimeout(function () {
        var h = decodeURIComponent(location.hash.slice(1)); if (!h) { return; }
        var el = document.getElementById(h); if (!el || !raiz.contains(el)) { return; }
        if (el.classList.contains('pr-noticia')) { fijar(el, true); }
        el.scrollIntoView({ block: 'start', behavior: 'instant' }); window.scrollBy(0, -100);
      }, 60);
      return function () { clearTimeout(t); };
    });
  }
})();
