/* Vertebral · portada: campo infinito de proyectos.
 * Una banda de filas fijas que se repite hacia los lados (solo existen en el DOM las celdas visibles). Se recorre arrastrando con
 * inercia, con la rueda o con el teclado, y cualquier movimiento (horizontal o vertical) desplaza el campo solo en horizontal; no
 * hay zoom. La pieza más cercana al puntero (o al centro) cobra color; al hacer clic, el campo se centra en ella, el resto se
 * desvanece y la imagen vuela a su lugar en la ficha (lo orquesta router.js con VTB.heroVolar). */
(function () {
  'use strict';
  var VTB = window.VTB;
  var quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var EASE = 'cubic-bezier(0.76, 0, 0.24, 1)';

  // Celdas grandes y sin contacto: la holgura entre celdas (STEP − TILE) debe superar el desplazamiento relativo máximo de dos vecinas
  // (2 × (JIT_POS + ONDA)) más lo que crece la celda en foco (×1.22, `--k` en campo.css). Si se agrandan TILE/JIT_POS/ONDA, subir STEP y revisar con la prueba de solapes (ver CLAUDE.md).
  var ESTRECHO = window.innerWidth < 720;
  var TILE = ESTRECHO ? 262 : 340, HUECO_MAX = 1.25, HUECO_MIN = 0.75, COLS_MAX = 7;
  var STEP = ESTRECHO ? 320 : 400;   // paso fijo entre celdas: ya no hay zoom
  var ZINICIO = 1;                               // tamaño fijo: el que tenía el campo al 100 %
  // true: las celdas muestran el emblema (inicio); false: la foto principal (Proyectos · Galería). Lo decide la página, no el visitante.
  var modoObjeto = true;
  if (window.VTB) { VTB.modoObjetoActivo = function () { return modoObjeto; }; }   // el router lo consulta para decidir el origen del vuelo de vuelta
  // el botón nombra la vista a la que lleva: «Lista» en Galería, «Galería» en Lista
  // Proyectos abre en Galería; la Lista solo con el botón, o al «Regresar» de una ficha a la que se llegó desde la Lista
  var leerVista = function () { var v = !!(window.VTB && VTB.volverLista); if (v) { VTB.volverLista = false; } return v; };
  if (window.VTB) { VTB.listaGuardada = leerVista; }
  var pintarNombre = function (el, p) { if (el) { el.textContent = p.titulo; } };   // nombre completo, sin etiqueta gris
  var filtroGuardado = { tip: [], pais: [], ctx: [], kw: [], est: [] };
  var busqueda = '';                 // texto del buscador del cajón (normalizado: minúsculas, sin acentos); se suma al filtro
  var norma = function (t) { return (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };   // el filtro elegido sobrevive al ir a una ficha y volver
  var JIT_POS = 18;                                    // amplitud del desplazamiento aleatorio de cada celda (px por eje)
  var ONDA = 8; 
  var JIT_X = JIT_POS, ONDA_X = ONDA, FASE_COL = 0;   // FASE_COL: desfase vertical propio de cada columna, para que las filas no se alineen entre columnas                         // el desplazamiento horizontal es mayor (a ambos lados); la holgura entre columnas lo absorbe
                                       // amplitud de una ondulación suave que rompe las filas y columnas rectas
  var ruido = function (c, r, sal) { var x = Math.sin(c * 127.1 + r * 311.7 + sal * 74.7) * 43758.5453; return x - Math.floor(x); };
  /* desplazamiento estable de la celda (c,r): azar propio + ondulación lenta; las imágenes no se giran ni se escalan */
  var desplazamiento = function (c, r) {
    return [
      (ruido(c, r, 1) * 2 - 1) * JIT_X + Math.sin(r * 1.37 + c * 0.53) * ONDA_X,
      (ruido(c, r, 2) * 2 - 1) * JIT_POS + Math.cos(c * 1.21 + r * 0.61) * ONDA + (ruido(c, 0, 5) * 2 - 1) * FASE_COL
    ];
  };
  var panelGuardado = null;         // proyecto que mostraba el panel izquierdo: el otro campo (inicio ↔ proyectos) arranca con el mismo
  var vistaGuardada = null;          // {ox, oy, escala}: al volver de una ficha, el campo reaparece donde estaba

  /* rótulo de título: misma estructura que vtb_rotulado() de PHP (una letra por <span>) */
  function rotular(el, texto, semilla) {
    el.textContent = '';
    var i = 0;
    texto.split(/(\s+)/).forEach(function (w) {
      if (!w) { return; }
      if (/^\s+$/.test(w)) { el.appendChild(document.createTextNode(' ')); return; }
      var pal = document.createElement('span'); pal.className = 'palabra';
      Array.from(w).forEach(function (c) {
        var l = document.createElement('span'); l.className = 'letra'; l.textContent = c; l.style.setProperty('--n', i);
        pal.appendChild(l); i++;
      });
      el.appendChild(pal); i++;
    });
  }

  VTB.montar.push(function (main) {
    var campo = main.querySelector('[data-campo]');
    if (!campo) { return; }
    var escena = campo.querySelector('[data-escena]'), rejilla = campo.querySelector('[data-rejilla]');
    var todos = JSON.parse(campo.querySelector('[data-piezas]').textContent);
    var datos = todos, N = todos.length;
    if (!N) { return; }
    var ayuda = campo.querySelector('[data-ayuda]'), lista = campo.querySelector('[data-lista]');
    var esProyectos = campo.dataset.vista === 'proyectos';
    modoObjeto = !esProyectos;
    var cambio = VTB.cambioCampo || null; VTB.cambioCampo = null;      // llegada desde el otro campo (inicio ↔ proyectos): se parte del modo anterior y se funde al nuevo
    if (cambio) { modoObjeto = cambio.deObjeto; }
    var enLista = false, filtrarLista = null;

    var limpiezas = [];
    var oyente = function (o, e, f, op) { o.addEventListener(e, f, op); limpiezas.push(function () { o.removeEventListener(e, f, op); }); };

    var W = 0, H = 0;
    var escala = ZINICIO, ox = 0, oy = 0;
    var tiles = new Map();                 // "c,r" → {el, img, c, r, i}
    var bloqueado = false, intro = false, focoActual = null, ptr = { x: null, y: null, dentro: false };
    var raf = 0;

    /* El campo solo se mueve en horizontal. Las columnas NO son todas iguales: siguen un patrón que se repite (PATRON = filas por columna), con
       columnas de 2 y de 3 filas mezcladas. Todas ocupan el alto de la pantalla, así que las de 3 filas llevan celdas más pequeñas (paso = alto / filas,
       como mucho STEP) y por tanto son más estrechas. Los N proyectos se reparten a lo largo de las celdas en orden (cum(c) = celdas anteriores a la
       columna c), así que recorriendo hacia un lado aparecen todos, sin moverse en vertical. */
    var PATRON = ESTRECHO ? [2, 3, 2, 2, 3, 2, 3, 2] : [2, 3, 2, 2, 3, 2, 3, 2], P = PATRON.length, PREF = [0];
    PATRON.forEach(function (k) { PREF.push(PREF[PREF.length - 1] + k); });
    var S = PREF[P];                                          // celdas por periodo del patrón
    var RATIO = TILE / STEP, HX = 1;   // HX: ancho de columna respecto al alto de celda: columnas más juntas en horizontal, imágenes más grandes que su hueco                                  // parte de la celda que ocupa la imagen: lo que queda es la holgura contra el contacto
    var geo = { 2: null, 3: null }, XP = [0], WP = 1, geoH = -1;
    var mod = function (a, m) { return ((a % m) + m) % m; };
    var kCol = function (c) { return PATRON[mod(c, P)]; };
    var cum = function (c) { return Math.floor(c / P) * S + PREF[mod(c, P)]; };
    var X = function (c) { return Math.floor(c / P) * WP + XP[mod(c, P)]; };   // borde izquierdo de la columna c
    var colEn = function (x) {                                // columna que contiene la coordenada x
      var q = Math.floor(x / WP), r = x - q * WP, m = 0;
      while (m < P - 1 && XP[m + 1] <= r) { m++; }
      return q * P + m;
    };
    /* Galería de Proyectos (pág. 13): 3 filas; las fotos verticales ocupan 2; proporción natural. Un «ciclo» contiene todos los
       proyectos (o los del filtro) y se repite hacia los lados. En este modo la «columna» c es el número de ciclo y «r» la celda del ciclo. */
    var mamp = esProyectos, lay = { cells: [], w: 1 }, GX = 14, GY = 24;
    /* Acomodos de las págs. 6, 7 y 12 del 11_DIC.pdf, en sus unidades (fila = 116). Cada hueco: x, ancho, fila, filas que ocupa.
       Se repiten en orden. Un hueco de dos filas sin foto vertical disponible se parte en dos de una fila. */
    var ACOMODOS = [
      { w: 870, h: [[0,103,0,1],[0,103,1,1],[103,207,2,1],[135,175,1,1],[318,159,0,2],[436,207,2,1],[485,158,0,2],[651,159,1,2],[737,103,0,1]] },
      { w: 858, h: [[0,199,0,1],[0,166,2,1],[173,199,2,1],[205,182,0,2],[379,176,2,1],[394,244,0,1],[561,161,1,2],[728,112,0,1],[728,112,1,1]] },
      { w: 872, h: [[0,114,0,1],[45,208,1,1],[174,156,0,1],[259,161,1,2],[335,170,0,1],[456,197,2,1],[545,195,0,2],[660,150,2,1],[747,112,0,1]] }
    ];
    var acomodar = function (sec, h, y0) {
      var cola = sec.slice(), cells = [], e = h / 116, x0 = 0, fin = 0;
      var toma = function (vertical) {
        for (var k = 0; k < cola.length; k++) { if (((datos[cola[k]].ar || 1.4) < 0.95) === vertical) { return cola.splice(k, 1)[0]; } }
        return null;
      };
      for (var n = 0; cola.length; n++) {
        var t = ACOMODOS[n % ACOMODOS.length];
        t.h.forEach(function (q) {
          if (!cola.length) { return; }
          var x = x0 + q[0] * e, w = Math.round(q[1] * e), poner = function (i, fila, filas) {
            cells.push({ i: i, x: x, y: y0 + fila * (h + GY), w: w, h: filas * h + (filas - 1) * GY });
            fin = Math.max(fin, x + w);
          };
          if (q[3] === 2) {
            var v = toma(true);
            if (v !== null) { poner(v, q[2], 2); return; }
            for (var f = 0; f < 2 && cola.length; f++) { poner(toma(false), q[2] + f, 1); }
            return;
          }
          var i = toma(false); poner(i !== null ? i : cola.shift(), q[2], 1);
        });
        x0 = cola.length ? x0 + t.w * e : fin + GX;
      }
      return { cells: cells, w: Math.max(x0, 1) };
    };
    var armar = function () {
      var b = escena.getBoundingClientRect();
      var y0 = Math.max(0, (W < 900 ? 150 : 98) - b.top), y1 = Math.min(H, window.innerHeight - 66 - b.top);
      var h = Math.max(70, (y1 - y0 - 2 * GY) / 3), x = [0, 0, 0], cells = [], sec = mapa || datos.map(function (p, i) { return i; });
      if (!mapa && W >= 900) { lay = acomodar(sec, h, y0); return; }   // sin filtro en pantallas anchas: los acomodos del PDF, con huecos
      sec.forEach(function (i) {
        var ar = datos[i].ar || 1.4, cell = { i: i }, f;
        if (ar < 0.95) {                                        // vertical: dos filas contiguas, las que terminen antes
          f = Math.max(x[0], x[1]) <= Math.max(x[1], x[2]) ? 0 : 1;
          cell.h = 2 * h + GY; cell.w = Math.round(cell.h * Math.max(0.62, ar)); cell.x = Math.max(x[f], x[f + 1]);
          x[f] = x[f + 1] = cell.x + cell.w + GX;
        } else {
          f = x.indexOf(Math.min(x[0], x[1], x[2]));
          cell.h = h; cell.w = Math.round(h * Math.min(1.9, ar)); cell.x = x[f]; x[f] += cell.w + GX;
        }
        cell.y = y0 + f * (h + GY); cells.push(cell);
      });
      var ancho = Math.max(x[0], x[1], x[2], 1);
      if (mapa && cells.length) {
        // con filtro el grupo queda al centro, no arriba: si todo cabe en una sola fila se pone en fila; si no, se centra el bloque de filas
        var fila = cells.reduce(function (t, c) { return t + c.w + GX; }, 0);
        if (fila - GX <= W - 96) {
          var xx = 0; cells.forEach(function (c) { c.x = xx; c.y = y0 + (y1 - y0 - c.h) / 2; xx += c.w + GX; }); ancho = xx;
        } else {
          var fondo = Math.max.apply(null, cells.map(function (c) { return c.y + c.h; })), dy = Math.max(0, (y1 - fondo) / 2);
          cells.forEach(function (c) { c.y += dy; });
        }
      }
      lay = { cells: cells, w: ancho };
    };
    var calcGeo = function () {
      if (mamp) { armar(); return; }
      [3, 4, 2].forEach(function (k) {
        var paso = Math.min(H / k, STEP);
        geo[k] = { paso: paso, tile: paso * RATIO, sc: paso / STEP, oy: (H - k * paso) / 2 };
      });
      XP = [0]; PATRON.forEach(function (k) { XP.push(XP[XP.length - 1] + geo[k].paso * HX); });
      WP = XP[P];
    };
    // centro (en coordenadas de la rejilla) de la celda (c,r), con su desplazamiento ya aplicado
    var centroCelda = function (c, r) {
      if (mamp) { var q = lay.cells[r]; return [c * lay.w + q.x + q.w / 2, q.y + q.h / 2]; }
      var g = geo[kCol(c)], d = desplazamiento(c, r);
      return [X(c) + g.paso * HX / 2 + d[0] * g.sc, g.oy + r * g.paso + g.paso / 2 + d[1] * g.sc];
    };
    var OY = 0;
    var mapa = null;                       // con un filtro: los índices de los proyectos que cumplen, en orden y sin repetirse; null = campo completo que se repite
    var ciclico = false;                   // con filtro: si el grupo no cabe en la zona libre (a la derecha del panel y sin tocar los costados), se repite como el campo completo
    var indice = function (c, r) {
      if (mamp) { return (mapa && !ciclico && c !== 0) || !lay.cells[r] ? -1 : lay.cells[r].i; }
      var k = cum(c) + r;
      if (mapa && ciclico) { return mapa[mod(k, mapa.length)]; }
      if (mapa) { return (c < 0 || k >= mapa.length) ? -1 : mapa[k]; }
      return mod(k, N);
    };
    var medir = function () {
      var b = escena.getBoundingClientRect(); W = b.width; H = b.height;
      if (H !== geoH) {                                       // la geometría depende del alto: si cambia, se rehacen las celdas
        geoH = H; calcGeo();
        tiles.forEach(function (t) { if (!t.el.classList.contains('elegida')) { t.el.remove(); } }); tiles.clear();
      }
      oy = OY;
      if (mapa && cabeGrupo() === ciclico) {                  // al redimensionar, el grupo pasó de caber a no caber (o al revés): se rehace el modo
        ciclico = !ciclico;
        tiles.forEach(function (t) { if (!t.el.classList.contains('elegida')) { t.el.remove(); } }); tiles.clear();
        centrarGrupo();
      }
    };

    /* ───────── Celdas: solo las visibles existen ───────── */
    /* con objeto sin fondo (y el interruptor en «Objetos») la celda muestra el objeto; si no, la foto principal. Conserva su proporción en la celda cuadrada. */
    var ponerImagen = function (el, img, p) {
      var usaObjeto = modoObjeto && !!p.objeto, ar = usaObjeto ? p.ar_objeto : p.ar;
      var el_ = VTB.fotoElegida && VTB.fotoElegida[p.id];      // última imagen de la galería que se dejó a la vista en la ficha de este proyecto
      if (!usaObjeto && el_) { ar = el_.ar; }
      // fotos: srcset 300/480/768 y «sizes» = ancho real con que se pinta en reposo (celda × variación --v; en verticales, × proporción).
      // En retina la mitad de las celdas baja la de 480 en vez de la de 768 (−43 % de peso en la primera pantalla); en pantallas 1x, la de 300.
      // Al recibir el foco (crece ×1,22) la celda pide su versión mayor: ver enfocar(). Objetos y foto elegida: una sola URL, como antes.
      var conSet = !usaObjeto && !el_ && p.mini_set;
      if (conSet) {
        var lado = parseFloat(el.style.width) || 300, v = parseFloat(img.style.getPropertyValue('--v')) || 1;
        img.dataset.sz = Math.ceil(lado * v * Math.min(1, ar || 1));
        img.sizes = img.dataset.sz + 'px';
        img.srcset = p.mini_set;
      } else { img.removeAttribute('srcset'); img.removeAttribute('sizes'); delete img.dataset.sz; }
      img.src = usaObjeto ? (p.objeto_mini || p.objeto) : (el_ ? el_.src : p.mini);
      el.classList.toggle('es-objeto', usaObjeto);
      img.style.width = img.style.height = '';
      if (mamp) { img.style.width = img.style.height = '100%'; }
      else if (ar >= 1) { img.style.width = '100%'; } else { img.style.height = '100%'; }
    };

    var crearTile = function (c, r) {
      var i = indice(c, r); if (i < 0) { return null; }      // con filtro, fuera del grupo de resultados no hay celdas
      var p = datos[i];
      var el = document.createElement('div'); el.className = 'campo-tile';
      if (mamp) {
        var q = lay.cells[r];
        var es = Math.max(0.6, (q.h - 46) / q.h);             // al pasar el cursor la foto se encoge dentro de la tarjeta
        el.style.setProperty('--s', es.toFixed(3)); el.style.setProperty('--cw', Math.round(Math.max(172, q.w * es + 16)) + 'px');
        el.style.width = q.w + 'px'; el.style.height = q.h + 'px'; el.style.left = (c * lay.w + q.x) + 'px'; el.style.top = q.y + 'px';
        el.dataset.i = i;
        var im = document.createElement('img'); im.alt = ''; im.draggable = false; im.decoding = 'async';
        ponerImagen(el, im, p); el.appendChild(im);
        var ley = document.createElement('p'); ley.className = 'campo-tile-ley'; ley.textContent = p.titulo; el.appendChild(ley);
        var ficha = document.createElement('div'); ficha.className = 'campo-tile-ficha'; ficha.setAttribute('aria-hidden', 'true');
        ficha.innerHTML = '<b></b><span class="f-lugar"></span><span class="f-tip"></span><span class="f-anio"></span>';
        ficha.children[0].textContent = p.titulo; ficha.children[1].textContent = p.lugar || ''; ficha.children[2].textContent = p.tip_n || ''; ficha.children[3].textContent = p.anio || '';
        el.appendChild(ficha); rejilla.appendChild(el);
        var tm = { el: el, img: im, c: c, r: r, i: i }; tiles.set(c + ',' + r, tm); marcarTile(tm);
        return tm;
      }
      var g = geo[kCol(c)];
      el.style.width = el.style.height = g.tile + 'px';
      el.style.left = (X(c) + (g.paso * HX - g.tile) / 2) + 'px'; el.style.top = (g.oy + r * g.paso + (g.paso - g.tile) / 2) + 'px';
      // distorsión de la rejilla, estable: cada celda se desplaza un poco (siempre igual para la misma celda; menos en las de 3 filas, que son más pequeñas); las imágenes no se giran ni se escalan
      var d = desplazamiento(c, r); el.style.translate = (d[0] * g.sc) + 'px ' + (d[1] * g.sc) + 'px';
      el.dataset.i = i;
      var img = document.createElement('img'); img.alt = ''; img.draggable = false; img.decoding = 'async';
      img.style.setProperty('--v', (0.66 + 0.34 * ruido(c, r, 3)).toFixed(3));   // tamaño propio de cada emblema (0.66–1.0 del máximo): más variación y algo más pequeños
      ponerImagen(el, img, p);
      el.appendChild(img); rejilla.appendChild(el);
      // leyenda bajo la imagen: nombre corto a la izquierda y tipo (casa, edificio, parque…) a la derecha, del ancho exacto de la foto
      var t = { el: el, img: img, c: c, r: r, i: i };
      tiles.set(c + ',' + r, t);
      if (typeof marcarTile === 'function') { marcarTile(t); }
      return t;
    };

    var sincronizar = function () {
      var buf = 1;
      if (mamp) {                                               // solo las celdas que se ven (con margen a los lados)
        var x0 = -ox - 500, x1 = W - ox + 500;
        var vivas = {};
        for (var k = Math.floor(x0 / lay.w); k <= Math.floor(x1 / lay.w); k++) {
          lay.cells.forEach(function (q, n) {
            var x = k * lay.w + q.x, id = k + ',' + n;
            if (x + q.w < x0 || x > x1) { return; }
            vivas[id] = true; if (!tiles.has(id)) { crearTile(k, n); }
          });
        }
        tiles.forEach(function (t, id) { if (!vivas[id] && !t.el.classList.contains('elegida')) { t.el.remove(); tiles.delete(id); } });
        return;
      }
      var c0 = colEn(-ox / escala) - buf, c1 = colEn((W - ox) / escala) + buf;
      tiles.forEach(function (t, k) {
        if (t.c < c0 || t.c > c1) { if (!t.el.classList.contains('elegida')) { t.el.remove(); tiles.delete(k); } }
      });
      for (var c = c0; c <= c1; c++) { for (var r = 0; r < kCol(c); r++) { if (!tiles.has(c + ',' + r)) { crearTile(c, r); } } }
    };

    /* Con filtro el campo deja de repetirse: si el grupo cabe en pantalla queda fijo en el centro; si no cabe, sólo se desplaza
       hasta sus bordes (con un pequeño margen), nunca hacia el vacío. Devuelve true si tuvo que corregir ox. */
    var MARGEN_GRUPO = 48;
    // zona libre: desde el borde derecho del panel izquierdo (si se ve) hasta el costado derecho
    var izqLibre = function () { return 0; };   // la vista previa va a la derecha y solo se ve al pasar el cursor: no reserva columna
    var anchoGrupo = function () { if (mamp) { return lay.w - GX; } var cols = 1; while (cum(cols) < mapa.length) { cols++; } return X(cols) * escala; };
    var cabeGrupo = function () { return anchoGrupo() + 2 * MARGEN_GRUPO <= W - izqLibre(); };
    var limitar = function () {
      if (!mapa || ciclico) { return false; }   // si no cabe, el campo se repite y no hay límites (como sin filtro)
      var L = izqLibre(), gw = anchoGrupo(), antes = ox;
      ox = L + (W - L) / 2 - gw / 2;
      return ox !== antes;
    };
    var aplicar = function () { if (limitar()) { vx = 0; } rejilla.style.transform = 'translate(' + ox + 'px,' + oy + 'px) scale(' + escala + ')'; document.body.style.backgroundPosition = ox + 'px 0'; };   // el papel de fondo viaja con el campo

    /* ───────── Foco: la celda más cercana al puntero (o al centro) ───────── */
    var celdaCercana = function (x, y) {
      var gx = (x - ox) / escala, gy = (y - oy) / escala;
      // con celdas desplazadas, la más cercana puede no ser la de la columna recta: se comparan las de las columnas vecinas
      var c0 = colEn(gx), mejor = [c0, 0], dm = Infinity;
      if (mamp) { tiles.forEach(function (t) { var ce = centroCelda(t.c, t.r), d = Math.hypot(ce[0] - gx, ce[1] - gy); if (d < dm) { dm = d; mejor = [t.c, t.r]; } }); return mejor; }
      for (var cc = c0 - 1; cc <= c0 + 1; cc++) {
        for (var rr = 0; rr < kCol(cc); rr++) {
          var ce = centroCelda(cc, rr), dist = Math.hypot(ce[0] - gx, ce[1] - gy);
          if (dist < dm) { dm = dist; mejor = [cc, rr]; }
        }
      }
      return mejor;
    };
    var actualizarFoco = function () {
      var x = ptr.dentro ? ptr.x : W / 2, y = ptr.dentro ? ptr.y : H / 2;
      var cr = celdaCercana(x, y), t = tiles.get(cr[0] + ',' + cr[1]);
      if (t && t.el.classList.contains('fuera')) { t = null; }
      // con ratón, sin el puntero sobre el campo no hay foco: ni al abrir ni al pasar por los controles que flotan encima (filtros rápidos,
      // Filtrar/Lista, panel). Antes caía a la celda del centro y cada cruce campo↔controles cambiaba el panel y bajaba otra foto grande: tirones.
      if (!ptr.dentro && window.matchMedia('(hover:hover)').matches) { t = null; }
      if (t && ptr.dentro) {   // con el puntero encima, sólo cuenta si está realmente sobre la imagen (sin margen alrededor)
        var ri = t.img.getBoundingClientRect(), eb = escena.getBoundingClientRect(), px = ptr.x + eb.left, py = ptr.y + eb.top;
        if (px < ri.left || px > ri.right || py < ri.top || py > ri.bottom) { t = null; }
      }
      if (t === focoActual) { return; }
      if (focoActual) { focoActual.el.classList.remove('foco'); }
      focoActual = t || null;
      if (!t) { return; }
      t.el.classList.add('foco');
      // la celda enfocada se pinta ×1,22: que el navegador elija con ese tamaño (en retina pasa de la de 480 a la de 768; no se vuelve a bajar)
      if (t.img.dataset.sz && t.img.srcset) { t.img.sizes = Math.ceil(t.img.dataset.sz * 1.22) + 'px'; }
    };

    /* ───────── Panel de control a la izquierda: muestra el proyecto bajo el cursor y se queda con el último ───────── */
    var panel = esProyectos ? null : campo.querySelector('[data-panel]');   // en Proyectos la ficha va sobre la propia imagen
    var panelId = null;
    var llenarPanel = function (p) {
      if (!panel || !p || panelId === p.id) { return; }
      panelId = p.id;
      var em = panel.querySelector('[data-panel-emblema]'), fo = panel.querySelector('[data-panel-foto]');
      if (p.objeto) { em.src = p.objeto_mini || p.objeto; em.hidden = false; } else { em.removeAttribute('src'); em.hidden = true; }
      // caja 2:3 con object-fit:cover: una foto apaisada se pinta a todo el alto, así que el ancho necesario es max(ancho, alto × proporción)
      if (p.foto_set) {
        var fw = fo.clientWidth || panel.clientWidth || 280, fh = fo.clientHeight || fw * 1.5;
        fo.sizes = Math.ceil(Math.max(fw, fh * (p.ar || 1))) + 'px'; fo.srcset = p.foto_set;
      } else { fo.removeAttribute('srcset'); fo.removeAttribute('sizes'); }
      fo.src = p.grande || p.mini;
      if (!fo.complete) { fo.onload = function () { marcarTapadas(); }; }
      pintarNombre(panel.querySelector('[data-panel-nombre]'), p);
      var d = panel.querySelector('[data-panel-datos]'); d.textContent = '';
      [p.lugar, p.tip_n].forEach(function (t) { if (t) { var l = document.createElement('span'); l.textContent = t; d.appendChild(l); } });
      panel.querySelector('[data-panel-anio]').textContent = p.anio ? String(p.anio) : '';
      panel.classList.add('lleno'); if (typeof marcarTapadas === 'function') { marcarTapadas(); }
      if (!quieto) { panel.classList.remove('cambia'); void panel.offsetWidth; panel.classList.add('cambia'); }
    };
    // piezas que tocan algún elemento del panel: más transparentes (el campo pasa por debajo del panel)
    var piezasPanel = panel ? [].slice.call(panel.querySelectorAll('[data-panel-emblema],[data-panel-foto],[data-panel-nombre],.campo-panel-pie')) : [];
    var marcarTapadas = function () {
      if (!piezasPanel.length || getComputedStyle(panel).display === 'none') { return; }
      if (!panel.classList.contains('lleno')) { tiles.forEach(function (t) { t.el.classList.remove('tapada'); }); return; }   // columna vacía (al cargar, con el lema): no tapa nada
      var M = 10, cajas = piezasPanel.filter(function (e) { return !e.hidden; }).map(function (e) { return e.getBoundingClientRect(); })
        .filter(function (r) { return r.width && r.height; });
      tiles.forEach(function (t) {
        var r = t.img.getBoundingClientRect(), toca = false;
        for (var k = 0; k < cajas.length && !toca; k++) { var b = cajas[k]; toca = r.right > b.left - M && r.left < b.right + M && r.bottom > b.top - M && r.top < b.bottom + M; }
        t.el.classList.toggle('tapada', toca);
      });
    };
    var actualizarPrevia = function () { if (focoActual && !bloqueado) { llenarPanel(datos[focoActual.i]); } };

    var tick = function () { raf = 0; sincronizar(); actualizarFoco(); actualizarPrevia(); marcarTapadas(); };
    var pedirTick = function () { if (!raf) { raf = requestAnimationFrame(tick); } };

    /* ───────── Zoom ───────── */
    /* Sin zoom: el tamaño es fijo. Estas funciones quedan como constantes porque otras partes las llaman. */
    var pintarZoom = function () {};
    var pasoPara = function () { return STEP; };
    var recolocar = function () {};

    /* ───────── Arrastre con inercia, pellizco y rueda ───────── */
    var arrastra = false, movio = false, px = 0, py = 0, muestras = [], vx = 0, vy = 0, inercia = 0, t0 = 0, tileDown = null;
    var punteros = new Map();

    var parar = function () { if (inercia) { cancelAnimationFrame(inercia); inercia = 0; } };
    var correr = function () {
      vx *= 0.94;
      if (Math.abs(vx) < 0.08) { inercia = 0; return; }
      ox += vx; aplicar(); pedirTick();
      inercia = requestAnimationFrame(correr);
    };

    oyente(escena, 'pointerdown', function (e) {
      if (bloqueado || (e.pointerType === 'mouse' && e.button !== 0)) { return; }
      parar(); ocultarAyuda();
      punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { escena.setPointerCapture(e.pointerId); } catch (err) { /* sin captura */ }
      arrastra = true; movio = false; px = e.clientX; py = e.clientY; muestras = [{ t: performance.now(), x: px, y: py }]; t0 = performance.now();
      tileDown = e.target.closest && e.target.closest('.campo-tile:not(.fuera)');
      campo.classList.add('arrastrando');
    });
    oyente(escena, 'pointermove', function (e) {
      var b = escena.getBoundingClientRect();
      ptr.x = e.clientX - b.left; ptr.y = e.clientY - b.top; ptr.dentro = e.pointerType === 'mouse'; ptr.visto = true;
      if (punteros.has(e.pointerId)) { punteros.set(e.pointerId, { x: e.clientX, y: e.clientY }); }
      if (arrastra) {
        var dx = e.clientX - px, dy = e.clientY - py;
        if (!movio && Math.hypot(e.clientX - muestras[0].x, e.clientY - muestras[0].y) > 5) { movio = true; }
        if (movio) {
          ox += dx + dy; aplicar();   // arrastrar en horizontal o en vertical mueve el campo siempre en horizontal
          var ahora = performance.now(); muestras.push({ t: ahora, x: e.clientX, y: e.clientY });
          while (muestras.length > 2 && ahora - muestras[0].t > 100) { muestras.shift(); }
        }
        px = e.clientX; py = e.clientY;
      }
      pedirTick();
    });
    var soltar = function (e) {
      punteros.delete(e.pointerId);
      if (!arrastra) { return; }
      arrastra = false; campo.classList.remove('arrastrando');
      if (!movio && performance.now() - t0 < 500 && tileDown && tileDown.dataset.i !== undefined) { entrar(parseInt(tileDown.dataset.i, 10), tileDown); return; }
      if (movio && !quieto && muestras.length > 1) {
        var a = muestras[0], b = muestras[muestras.length - 1], dt = Math.max(1, b.t - a.t);
        vx = ((b.x - a.x) + (b.y - a.y)) / dt * 16; vy = 0;
        if (Math.abs(vx) > 0.5) { inercia = requestAnimationFrame(correr); }
      }
    };
    oyente(escena, 'pointerup', soltar);
    oyente(escena, 'pointercancel', soltar);
    oyente(escena, 'pointerleave', function (e) { if (e.pointerType === 'mouse') { ptr.dentro = false; pedirTick(); } });

    oyente(escena, 'wheel', function (e) {
      if (bloqueado || enLista) { return; }
      e.preventDefault(); parar(); ocultarAyuda();
      var k = e.deltaMode === 1 ? 16 : 1, d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * k;
      ox -= d; aplicar(); pedirTick();   // la rueda (vertical u horizontal) mueve el campo en horizontal
    }, { passive: false });

    oyente(document, 'keydown', function (e) {
      if (bloqueado || enLista || (cajon && cajon.classList.contains('abierto') && e.target.closest && e.target.closest('.campo-cajon')) || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '')) { return; }
      var paso = 120, m = { ArrowLeft: paso, ArrowUp: paso, ArrowRight: -paso, ArrowDown: -paso }[e.key];
      if (m) { e.preventDefault(); ox += m; aplicar(); pedirTick(); }
    });

    var ocultarAyuda = function () { if (ayuda && !ayuda.hidden) { ayuda.classList.add('oculta'); } };
    if (ayuda) { ayuda.hidden = false; setTimeout(function () { if (ayuda) { ayuda.classList.add('oculta'); } }, 5200); }

    /* ───────── Teclado y lectores de pantalla: la lista de enlaces lleva el campo hasta cada proyecto ───────── */
    if (lista) {
      oyente(lista, 'focusin', function (e) {
        var a = e.target.closest('a[data-i]'); if (!a) { return; }
        centrarEn(parseInt(a.dataset.i, 10), true);
      });
    }

    /* ───────── Centrar una pieza (instantáneo o animado) ───────── */
    var cercanaA = function (i, x, y) {
      // de las celdas que repiten el proyecto i, la más próxima al punto (x,y)
      if (mamp) {
        var n = lay.cells.findIndex(function (q) { return q.i === i; }); if (n < 0) { return null; }
        var q = lay.cells[n], cic = (mapa && !ciclico) ? 0 : Math.round(((x - ox) - q.x - q.w / 2) / lay.w);
        return [cic, n];
      }
      if (mapa && !ciclico) {                                 // con filtro cada proyecto está una sola vez: se busca su columna y su fila por posición
        var k = mapa.indexOf(i); if (k < 0) { return null; }
        var c1 = 0; while (cum(c1 + 1) <= k) { c1++; }
        return [c1, k - cum(c1)];
      }
      var gx = (x - ox) / escala, gy = (y - oy) / escala, cc = colEn(gx), mejor = null, dmin = Infinity;
      for (var c = cc - N; c <= cc + N; c++) {
        for (var r = 0; r < kCol(c); r++) {
          if (indice(c, r) !== i) { continue; }
          var ce = centroCelda(c, r), d = Math.hypot(ce[0] - gx, ce[1] - gy);
          if (d < dmin) { dmin = d; mejor = [c, r]; }
        }
      }
      return mejor;
    };
    var origenPara = function (c, r) { var ce = centroCelda(c, r); return [W / 2 - ce[0] * escala, OY]; };   // solo se centra en horizontal; la fila no se mueve
    function centrarEn(i, animado) {
      var cr = cercanaA(i, W / 2, H / 2); if (!cr) { return; }
      var o = origenPara(cr[0], cr[1]);
      if (animado && !quieto) { rejilla.style.transition = 'transform 500ms ' + EASE; document.body.style.transition = 'background-position 500ms ' + EASE; ox = o[0]; oy = o[1]; aplicar(); setTimeout(function () { rejilla.style.transition = ''; document.body.style.transition = ''; pedirTick(); }, 520); }
      else { ox = o[0]; oy = o[1]; aplicar(); }
      pedirTick();
    }

    /* ───────── Entrar a un proyecto: se centra, el resto se desvanece y la imagen vuela a la ficha ───────── */
    var entrar = function (i, tileEl) {
      if (bloqueado) { return; }
      bloqueado = true; parar();
      var p = datos[i];
      if (VTB.prefetch) { VTB.prefetch(p.url); }                          // la página se pide mientras la escena se prepara
      var t = null; tiles.forEach(function (x) { if (x.el === tileEl) { t = x; } });
      if (!t) { t = tiles.get(celdaCercana(W / 2, H / 2).join(',')); }
      t.el.classList.add('elegida'); campo.classList.add('saliendo');
      var dur = quieto ? 0 : 600, o = origenPara(t.c, t.r);
      if (dur) { rejilla.style.transition = 'transform ' + dur + 'ms ' + EASE; }
      ox = o[0]; oy = o[1]; aplicar();
      setTimeout(function () {
        rejilla.style.transition = '';
        var r = t.img.getBoundingClientRect();
        vistaGuardada = { ox: ox, oy: oy, escala: escala, v: esProyectos };
        VTB.navegar(p.url, { origen: { rect: { left: r.left, top: r.top, width: r.width, height: r.height }, src: p.grande || p.mini, desdeObjeto: t.el.classList.contains('es-objeto'), srcObjeto: t.el.classList.contains('es-objeto') ? (p.objeto || '') : ((VTB.fotoElegida && VTB.fotoElegida[p.id]) ? VTB.fotoElegida[p.id].src : '') } });
      }, dur + (quieto ? 0 : 60));
    };

    /* ───────── API para el router (volver desde una ficha) ───────── */
    VTB.campo = {
      // inicio ↔ proyectos: el router funde emblemas ↔ fotos al hacer clic, mientras carga la página nueva; devuelve lo que tarda
      fundirA: function (valor) { if (enLista || modoObjeto === valor) { return 0; } clearTimeout(tLlegada); cambiarModo(valor); return (quieto ? DUR_QUIETO : DUR_FUNDIDO + ESPERA_OLA) + 40; },
      rectDe: function (id) {
        if (enLista) {
          var pa = filaActiva && datos[parseInt(filaActiva.dataset.i, 10)];
          return pa && pa.id === id && lFoto ? { rect: lFoto.getBoundingClientRect(), img: lFoto } : null;
        }
        var mejor = null, dmin = Infinity;
        tiles.forEach(function (t) {
          if (datos[t.i].id !== id) { return; }
          var r = t.img.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - W / 2, r.top + r.height / 2 - H / 2);
          if (d < dmin) { dmin = d; mejor = t; }
        });
        return mejor ? { rect: mejor.img.getBoundingClientRect(), img: mejor.img } : null;
      },
    };



    /* ───────── Interruptor Objetos / Foto principal ───────── */
    var btnModo = campo.querySelector('[data-modo]');
    var pintarModo = function () {
      if (!btnModo) { return; }
      btnModo.setAttribute('aria-checked', modoObjeto ? 'true' : 'false');
      var rot = btnModo.querySelector('.campo-modo-t'); if (rot) { rot.textContent = modoObjeto ? 'Emblemas' : 'Imágenes'; }   // la palabra nombra lo que se muestra
    };
    // fotos ↔ objetos: la imagen nueva «crece» desde la silueta de la anterior (o se recoge hasta ella) mientras la vieja se desvanece.
    // Una copia de la imagen anterior queda encima; ambas se recortan con clip-path hacia/desde la caja visible de la otra, así el cambio se lee como
    // una sola pieza que se transforma. Ola radial desde el centro de la pantalla. Sólo cambian las piezas que tienen objeto.
    var DUR_FUNDIDO = 680, ESPERA_OLA = 260, DUR_QUIETO = 220;
    var EASE_MORPH = 'cubic-bezier(.16,1,.3,1)', EASE_SALE = 'cubic-bezier(.4,0,.2,1)';
    // caja realmente visible de una imagen (con object-fit:contain deja bandas vacías alrededor del objeto)
    var cajaVisible = function (img, r, ajuste) {
      var nw = img.naturalWidth, nh = img.naturalHeight;
      if (ajuste !== 'contain' || !nw || !nh) { return { l: r.left, t: r.top, w: r.width, h: r.height }; }
      var k = Math.min(r.width / nw, r.height / nh), w = nw * k, h = nh * k;
      return { l: r.left + (r.width - w) / 2, t: r.top + (r.height - h) / 2, w: w, h: h };
    };
    var recorteHacia = function (v, caja) {     // inset() que deja visible sólo «v» dentro de la caja «caja» (porcentajes; nunca negativos)
      var c = function (x) { return Math.max(0, x).toFixed(2) + '%'; };
      return 'inset(' + c((v.t - caja.top) / caja.height * 100) + ' ' + c((caja.right - v.l - v.w) / caja.width * 100) + ' ' + c((caja.bottom - v.t - v.h) / caja.height * 100) + ' ' + c((v.l - caja.left) / caja.width * 100) + ')';
    };
    var fundir = function (t, espera) {
      var tok = t.tok = (t.tok || 0) + 1;
      if (t.fantasma) {                                   // interrumpido: se deshace el fundido en curso y la pieza queda en su estado final
        t.fantasma.remove(); t.fantasma = null; t.img.getAnimations().forEach(function (a) { a.cancel(); });
        t.img.style.opacity = ''; t.img.style.transition = '';
        ponerImagen(t.el, t.img, datos[t.i]); return;
      }
      var cs = getComputedStyle(t.img), op = parseFloat(cs.opacity) || 1, ajusteAntes = cs.objectFit;
      var rAntes = t.img.getBoundingClientRect(), vAntes = cajaVisible(t.img, rAntes, ajusteAntes);
      var eraObjeto = t.el.classList.contains('es-objeto');
      var fantasma = t.img.cloneNode(false);              // copia exacta de la imagen actual (misma fuente y tamaño)
      fantasma.decoding = 'sync';                         // se pinta en el mismo cuadro: si no, un instante se vería el contenido nuevo y luego volvería el viejo
      fantasma.style.gridArea = '1 / 1'; fantasma.style.objectFit = ajusteAntes; fantasma.style.pointerEvents = 'none'; fantasma.setAttribute('aria-hidden', 'true');
      t.img.style.gridArea = '1 / 1';
      t.el.appendChild(fantasma); t.fantasma = fantasma;
      t.img.style.transition = 'none'; t.img.style.opacity = '0';   // la real nace invisible (sin transición CSS) hasta que arranque su fundido
      ponerImagen(t.el, t.img, datos[t.i]);               // la imagen real pasa al nuevo contenido
      var listo = t.img.decode ? t.img.decode().catch(function () {}) : Promise.resolve();
      listo.then(function () {
        if (t.tok !== tok) { return; }
        var fin = function () {                           // devolver el control a la hoja de estilos sin que salte ni se anime
          if (t.tok !== tok) { return; }
          t.img.getAnimations().forEach(function (a) { a.cancel(); });   // un fill 'both' terminado seguiría imponiendo el estado sobre la hoja de estilos
          t.img.style.opacity = ''; void t.img.offsetWidth; t.img.style.transition = '';
        };
        var quita = function () { if (t.fantasma === fantasma) { fantasma.remove(); t.fantasma = null; } };
        if (quieto) {                                     // movimiento reducido: sólo un fundido breve, sin recortes ni escalas
          var o = { duration: DUR_QUIETO, easing: 'ease-out', fill: 'both' };
          t.img.animate([{ opacity: 0 }, { opacity: op }], o).onfinish = fin;
          fantasma.animate([{ opacity: op }, { opacity: 0 }], o).onfinish = quita; return;
        }
        var rDespues = t.img.getBoundingClientRect(), vDespues = cajaVisible(t.img, rDespues, getComputedStyle(t.img).objectFit);
        var llegaObjeto = !eraObjeto;                     // el cambio es foto → emblema (o al revés)
        var cEntra = recorteHacia(vAntes, rDespues), cSale = recorteHacia(vDespues, rAntes);
        var base = { delay: espera || 0, fill: 'both' };
        // entra: la silueta aparece rápido y la caja se abre (o, si es un emblema, se asienta con un ligero crecimiento)
        t.img.animate([{ clipPath: llegaObjeto ? 'inset(0% 0% 0% 0%)' : cEntra }, { clipPath: 'inset(0% 0% 0% 0%)' }], Object.assign({ duration: DUR_FUNDIDO, easing: EASE_MORPH }, base));
        t.img.animate([{ opacity: 0 }, { opacity: op }], Object.assign({ duration: Math.round(DUR_FUNDIDO * 0.55), easing: 'ease-out' }, base));
        if (llegaObjeto) { t.img.animate([{ transform: 'scale(.9)' }, { transform: 'scale(1)' }], Object.assign({ duration: DUR_FUNDIDO, easing: EASE_MORPH }, base)).onfinish = fin; }
        else { t.img.animate([{ transform: 'scale(1)' }, { transform: 'scale(1)' }], Object.assign({ duration: DUR_FUNDIDO }, base)).onfinish = fin; }
        // sale: la anterior se recoge hacia la silueta de la nueva mientras se desvanece, más rápido de lo que la otra entra
        var dSale = Math.round(DUR_FUNDIDO * 0.7);
        fantasma.animate([{ clipPath: 'inset(0% 0% 0% 0%)' }, { clipPath: llegaObjeto ? cSale : 'inset(0% 0% 0% 0%)' }], Object.assign({ duration: dSale, easing: EASE_SALE }, base));
        fantasma.animate([{ opacity: op, transform: 'scale(1)' }, { opacity: 0, transform: eraObjeto ? 'scale(.94)' : 'scale(1)' }], Object.assign({ duration: dSale, easing: EASE_SALE }, base)).onfinish = quita;
      });
    };
    var cambiarModo = function (valor) {
      if (modoObjeto === valor) { return; }
      modoObjeto = valor; pintarModo();
      var cx = innerWidth / 2, cy = innerHeight / 2, maxD = Math.hypot(cx, cy) || 1;
      tiles.forEach(function (t) {
        if (!datos[t.i].objeto) { ponerImagen(t.el, t.img, datos[t.i]); return; }
        var r = t.el.getBoundingClientRect();
        fundir(t, quieto ? 0 : Math.min(1, Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy) / maxD) * ESPERA_OLA);
      });
    };
    if (btnModo) {
      pintarModo();
      oyente(btnModo, 'click', function () { clearTimeout(tLlegada); cambiarModo(!modoObjeto); try { localStorage.setItem('vtb_modo', modoObjeto ? 'objetos' : 'fotos'); } catch (e) {} });
    }
    // «Proyectos» del menú llega con ?modo=fotos: el campo abre con las fotos y, tras una pausa, el interruptor se enciende solo para que se vea el cambio
    var tLlegada = 0;
    var tipParam = (/[?&]filtro=([^&#]+)/.exec(location.search) || [])[1];
    tipParam = tipParam ? decodeURIComponent(tipParam) : '';
    if (tipParam) {
      // una tipología del menú: el campo abre con las fotos, sin encender los objetos, y con ese filtro activo
      modoObjeto = false; pintarModo();
    }
    if (cambio && modoObjeto === esProyectos) {          // inicio → proyectos: los emblemas se funden en fotos (y al revés)
      tLlegada = setTimeout(function () { cambiarModo(!esProyectos); }, quieto ? 0 : 140);
      limpiezas.push(function () { clearTimeout(tLlegada); });
    }

    /* ───────── Filtro: botón arriba a la derecha + cajón lateral. Sólo se muestran los proyectos elegidos ───────── */
    var btnFiltro = campo.querySelector('[data-filtro-abrir]'), cajon = campo.querySelector('[data-cajon]'), fondo = campo.querySelector('[data-cajon-fondo]');
    var filtroN = campo.querySelector('[data-filtro-n]'), filtroCuenta = campo.querySelector('[data-filtro-cuenta]'), filtroVacio = campo.querySelector('[data-filtro-vacio]');
    var pildoras = [].slice.call(campo.querySelectorAll('.filtro[data-grupo]'));
    var buscadores = [].slice.call(campo.querySelectorAll('[data-filtro-buscar]'));
    var coincide = function (p, f) {
      if (busqueda && norma([p.titulo, p.lugar, p.tip_n, p.anio].join(' ')).indexOf(busqueda) < 0) { return false; }
      return (!f.tip.length || p.tip.some(function (t) { return f.tip.indexOf(t) > -1; })) && (!f.pais.length || f.pais.indexOf(p.pais) > -1) && (!f.ctx.length || (p.ctx || []).some(function (t) { return f.ctx.indexOf(t) > -1; })) && (!f.kw.length || (p.kw || []).some(function (t) { return f.kw.indexOf(t) > -1; })) && (!f.est.length || f.est.indexOf(p.est) > -1);
    };
    var pintarPildoras = function () {
      pildoras.forEach(function (b) { b.setAttribute('aria-pressed', filtroGuardado[b.dataset.grupo].indexOf(b.dataset.valor) > -1 ? 'true' : 'false'); });
      var activos = filtroGuardado.tip.length + filtroGuardado.pais.length + filtroGuardado.ctx.length + filtroGuardado.kw.length + filtroGuardado.est.length + (busqueda ? 1 : 0);
      if (filtroN) { filtroN.hidden = !activos; filtroN.textContent = String(activos); }
      var bf = campo.querySelector('[data-filtro-abrir]'); if (bf) { bf.classList.toggle('con-filtro', !!activos); }   // el punto naranja del icono se queda mientras haya filtro
      var cuantos = todos.filter(function (p) { return coincide(p, filtroGuardado); }).length;
      if (filtroCuenta) { filtroCuenta.textContent = String(cuantos); }
      if (filtroVacio) { filtroVacio.hidden = cuantos > 0; }
      return cuantos;
    };
    var hayFiltro = function () { return !!busqueda || filtroGuardado.tip.length + filtroGuardado.pais.length + filtroGuardado.ctx.length + filtroGuardado.kw.length + filtroGuardado.est.length > 0; };
    // los proyectos que no cumplen el filtro siguen en el campo, muy tenues y sin poder entrar a ellos
    var marcarTile = function (t) { t.el.classList.toggle('fuera', hayFiltro() && !coincide(datos[t.i], filtroGuardado)); };
    // con un filtro activo el campo se reduce a los resultados: se agrupan en el centro y el resto desaparece (sin filtro, vuelve el campo completo)
    var reconstruirMapa = function () {
      mapa = null;
      if (!hayFiltro()) { return; }
      var m = []; datos.forEach(function (p, i) { if (coincide(p, filtroGuardado)) { m.push(i); } });
      if (m.length) { mapa = m; }                      // sin resultados se deja el campo completo (el cajón ya lo avisa)
      if (mamp) { armar(); }
      ciclico = !!mapa && !cabeGrupo();
    };
    var centrarGrupo = function () {
      var L = izqLibre();
      if (ciclico) { ox = L + MARGEN_GRUPO; }                             // no cabe: empieza al borde de la zona libre y sigue infinito
      else { ox = L + (W - L) / 2 - anchoGrupo() / 2; }                   // cabe: centrado en la zona libre, fijo
      oy = OY; aplicar();
    };
    var tReagrupa = 0;
    var cambiarFiltro = function () {
      pintarPildoras();
      if (filtrarLista) { filtrarLista(); }
      clearTimeout(tReagrupa);
      var rehacer = function () {
        tiles.forEach(function (t) { if (!t.el.classList.contains('elegida')) { t.el.remove(); } }); tiles.clear();
        if (focoActual) { focoActual = null; }
        reconstruirMapa(); if (mamp) { armar(); }
        if (mapa) { centrarGrupo(); } else { var c = mamp ? [0, OY] : origenPara(3, 0); ox = c[0]; oy = OY; aplicar(); }
        sincronizar();
        if (!quieto) {                                   // las nuevas aparecen desde el centro hacia afuera
          tiles.forEach(function (t) {
            var r = t.el.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - W / 2, r.top + r.height / 2 - (H / 2 + escena.getBoundingClientRect().top));
            t.img.style.transitionDelay = Math.min(500, d * 0.5) + 'ms';
          });
        }
        void campo.offsetWidth; campo.classList.remove('reagrupando');
        setTimeout(function () { tiles.forEach(function (t) { t.img.style.transitionDelay = ''; }); }, 1200);
        pedirTick(); actualizarFoco();
      };
      if (quieto) { rehacer(); return; }
      campo.classList.add('reagrupando');                // los actuales se desvanecen y luego entra el grupo nuevo
      tReagrupa = setTimeout(rehacer, 280);
    };
    // llegada desde el menú: «Proyectos» limpia el filtro; una tipología lo deja con esa tipología.
    // Al pasar de un campo al otro (inicio ↔ proyectos) el filtro tampoco se conserva: cada uno empieza sin filtro (al volver de una ficha, sí)
    if (tipParam || VTB.reiniciarFiltro || cambio) {
      VTB.reiniciarFiltro = false;
      filtroGuardado = { tip: [], pais: [], ctx: [], kw: [], est: [] }; busqueda = '';
      if (tipParam && pildoras.some(function (p) { return p.dataset.grupo === 'tip' && p.dataset.valor === tipParam; })) { filtroGuardado.tip = [tipParam]; }
    }
    pildoras.forEach(function (b) {
      oyente(b, 'click', function () {
        // un solo filtro a la vez: elegir uno reemplaza al anterior (sea tipología o país); volver a pulsarlo lo quita
        var activo = filtroGuardado[b.dataset.grupo].indexOf(b.dataset.valor) > -1;
        filtroGuardado = { tip: [], pais: [], ctx: [], kw: [], est: [] };
        if (!activo) { filtroGuardado[b.dataset.grupo] = [b.dataset.valor]; }
        cambiarFiltro();
      });
    });
    var limpiar = campo.querySelector('[data-filtro-limpiar]');
    if (limpiar) { oyente(limpiar, 'click', function () { filtroGuardado = { tip: [], pais: [], ctx: [], kw: [], est: [] }; busqueda = ''; buscadores.forEach(function (b) { b.value = ''; }); cambiarFiltro(); }); }
    // buscador del cajón: se suma a los demás filtros (campo y lista); espera a que se deje de escribir para reagrupar el campo
    var tBusca = 0;
    var buscar = function (b) {
      var q = norma(b.value.trim()); if (q === busqueda) { return; }
      busqueda = q; buscadores.forEach(function (o) { if (o !== b) { o.value = b.value; } }); cambiarFiltro();
    };
    buscadores.forEach(function (b) {
      if (busqueda) { b.value = busqueda; }
      oyente(b, 'input', function () { clearTimeout(tBusca); tBusca = setTimeout(function () { buscar(b); }, 260); });
      oyente(b, 'keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(tBusca); buscar(b); } });
    });
    limpiezas.push(function () { clearTimeout(tBusca); });
    var abrirCajon = function () {
      cajon.hidden = false; fondo.hidden = false; btnFiltro.setAttribute('aria-expanded', 'true');
      void cajon.offsetWidth;                          // fija el estado cerrado antes de animar la apertura
      cajon.classList.add('abierto'); fondo.classList.add('abierto');
      var p = cajon.querySelector('.filtro, button'); if (p) { p.focus({ preventScroll: true }); }
    };
    var cerrarCajon = function () {
      cajon.classList.remove('abierto'); fondo.classList.remove('abierto'); btnFiltro.setAttribute('aria-expanded', 'false');
      setTimeout(function () { if (!cajon.classList.contains('abierto')) { cajon.hidden = true; fondo.hidden = true; } }, quieto ? 0 : 320);
      btnFiltro.focus({ preventScroll: true });
    };
    if (btnFiltro && cajon) {
      oyente(btnFiltro, 'click', function () { if (cajon.classList.contains('abierto')) { cerrarCajon(); } else { abrirCajon(); } });
      oyente(fondo, 'click', cerrarCajon);
      oyente(cajon.querySelector('[data-cajon-cerrar]'), 'click', cerrarCajon);
      oyente(document, 'keydown', function (e) { if (e.key === 'Escape' && cajon.classList.contains('abierto')) { e.stopPropagation(); cerrarCajon(); } }, true);
      // clic fuera del cajón: se cierra, salvo que sea sobre un emblema o una imagen (ahí el clic hace lo suyo). Arrastrar no cuenta.
      var abajo = null;
      oyente(document, 'pointerdown', function (e) { abajo = { x: e.clientX, y: e.clientY, en: e.target }; }, true);
      oyente(document, 'click', function (e) {
        if (!cajon.classList.contains('abierto') || !e.target.closest) { return; }
        if (abajo && e.detail && Math.hypot(e.clientX - abajo.x, e.clientY - abajo.y) > 5) { return; }
        var en = e.detail && abajo ? abajo.en : e.target;          // donde se pulsó: el campo puede capturar el puntero y cambiar el destino del clic
        if (en.closest('.campo-cajon,[data-filtro-abrir],[data-filtro-limpiar],.campo-tile:not(.fuera),.lista-fila,.lista-foto')) { return; }
        cerrarCajon();
      }, true);
    }

    /* ───────── Arranque ───────── */
    medir();
    var volverA = VTB.volverA; VTB.volverA = null;
    if (vistaGuardada && vistaGuardada.v !== esProyectos) { vistaGuardada = null; }
    if (tipParam) { vistaGuardada = null; }                  // llegar por una tipología reinicia la vista: se vuelve a centrar
    var volverMatch = volverA && todos.some(function (p) { return p.id === volverA && coincide(p, filtroGuardado); });
    pintarPildoras();
    reconstruirMapa();
    if (vistaGuardada) { escala = vistaGuardada.escala; }
    STEP = pasoPara(escala);                            // el paso depende del zoom: va antes de calcular cualquier origen
    if (vistaGuardada) { ox = vistaGuardada.ox; oy = OY; }
    else {
      var c = mamp ? [0, OY] : origenPara(3, 0); ox = c[0]; oy = OY;
      var iAr = datos.findIndex(function (p) { return /\/arabica-condesa\/?$/.test(p.url || ''); });   // proyecto central al abrir el sitio
      if (iAr > -1 && !tipParam && !mamp) { centrarEn(iAr, false); }
    }
    if (volverA && (!tipParam || volverMatch)) {
      var idx = datos.findIndex(function (p) { return p.id === volverA; });
      if (idx > -1) { centrarEn(idx, false); }
    }
    // con un filtro de entrada (o guardado), los resultados quedan agrupados en el centro, salvo al volver de una ficha de uno de ellos
    if (mapa && !volverMatch) { centrarGrupo(); }
    aplicar(); pintarZoom(); sincronizar(); actualizarFoco();

    // llegada desde el otro campo: cada pieza viaja desde donde estaba su imagen hasta su sitio. Las animaciones nacen en pausa (en su primer cuadro, tapadas por el campo viejo)
    // y el router las suelta en el mismo cuadro en que retira el campo viejo, para que el relevo sea invisible. Sin router (o si tarda), arrancan solas.
    var llegada = VTB.llegada = { anims: [], jugado: false, play: function () { if (llegada.jugado) { return; } llegada.jugado = true; llegada.anims.forEach(function (a) { try { a.play(); } catch (e) {} }); } };
    if (cambio && !quieto && VTB.cajasCampo) {
      var cajas = VTB.cajasCampo, cx0 = innerWidth / 2, cy0 = innerHeight / 2, maxD0 = Math.hypot(cx0, cy0) || 1;
      tiles.forEach(function (t) {
        var a = cajas[datos[t.i].id], er = t.el.getBoundingClientRect(), b = t.img.getBoundingClientRect(), an;
        if (a && b.width && b.height) {
          delete cajas[datos[t.i].id];
          var ox = b.left - er.left, oy = b.top - er.top, dist = Math.min(1, Math.hypot(b.left + b.width / 2 - cx0, b.top + b.height / 2 - cy0) / maxD0);
          an = t.el.animate([{ transformOrigin: ox + 'px ' + oy + 'px', transform: 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px) scale(' + (a.width / b.width) + ',' + (a.height / b.height) + ')' }, { transformOrigin: ox + 'px ' + oy + 'px', transform: 'none' }], { duration: 780, delay: Math.round(dist * 140), easing: 'cubic-bezier(.65,0,.2,1)', fill: 'backwards' });
        } else { an = t.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: 260, fill: 'backwards' }); }
        an.pause(); llegada.anims.push(an);
      });
      var tl = setTimeout(llegada.play, 1500); limpiezas.push(function () { clearTimeout(tl); });
    }
    VTB.cajasCampo = null;
    // el panel no empieza vacío: muestra el proyecto que queda al centro (o al que se vuelve)
    if (cambio && panel) { panel.style.transition = 'none'; }        // llegada desde el otro campo: el panel ya estaba lleno, no se vuelve a fundir
    // inicio ↔ proyectos: el panel NO hereda el proyecto que se mostraba; empieza vacío con el lema, como en una carga normal
    var pSigue = null; if (cambio) { panelGuardado = null; }
    var quietoAntes = quieto; if (pSigue) { quieto = true; }           // sin la animación de cambio de proyecto
    if (pSigue) { llenarPanel(pSigue); }
    // al cargar, la columna queda vacía y se ve el lema; el primer proyecto bajo el cursor la llena (y el lema se va)
    quieto = quietoAntes;
    if (cambio && panel) { void panel.offsetWidth; requestAnimationFrame(function () { panel.style.transition = ''; }); }
    if (volverA) { var iv = datos.findIndex(function (p) { return p.id === volverA; }); if (iv > -1) { panelId = null; llenarPanel(datos[iv]); } }

    /* ───────── Proyectos · modo Lista ───────── */
    var vistaLista = campo.querySelector('[data-lista-vista]'), btnVista = campo.querySelector('[data-vista-toggle]');
    if (vistaLista && btnVista) {
      var filas = [].slice.call(vistaLista.querySelectorAll('[data-lista-fila]'));
      var vacia = vistaLista.querySelector('[data-lista-vacia]');
      var lEmblema = vistaLista.querySelector('[data-lista-emblema]'), lDetalle = vistaLista.querySelector('[data-lista-detalle]');
      var lFoto = vistaLista.querySelector('[data-lista-foto]'), filaActiva = null;
      // el emblema siempre queda a la altura de la fila activa; si la fila sale de la lista (al desplazarla), se oculta
      var alinearEmblema = function () {
        if (!filaActiva || lEmblema.hidden) { lEmblema.classList.remove('visible'); return; }
        var rv = vistaLista.getBoundingClientRect(), rf = filaActiva.getBoundingClientRect(), rl = vistaLista.querySelector('[data-lista-filas]').getBoundingClientRect();
        var cy = rf.top + rf.height / 2;
        lEmblema.style.setProperty('--y', (cy - rv.top).toFixed(1) + 'px');
        lEmblema.classList.toggle('visible', cy >= rl.top && cy <= rl.bottom);
      };
      var mostrarFila = function (a) {
        if (!a || a === filaActiva) { return; }
        if (filaActiva) { filaActiva.classList.remove('activa'); }
        filaActiva = a; a.classList.add('activa');
        var p = datos[parseInt(a.dataset.i, 10)];
        lFoto.src = p.grande || p.mini; lFoto.style.setProperty('--ar', p.ar || 1.5);
        pintarNombre(vistaLista.querySelector('[data-lista-nombre]'), p);
        var d = vistaLista.querySelector('[data-lista-datos]'); d.textContent = '';
        [p.lugar, p.tip_n].forEach(function (t) { if (t) { var l = document.createElement('span'); l.textContent = t; d.appendChild(l); } });
        vistaLista.querySelector('[data-lista-anio]').textContent = p.anio ? String(p.anio) : '';
        if (p.objeto) { lEmblema.src = p.objeto_mini || p.objeto; lEmblema.hidden = false; } else { lEmblema.hidden = true; }
        // el emblema se alinea con la fila (dentro de la vista de lista)
        alinearEmblema();
        lDetalle.classList.add('visible');
        if (!quieto) { lDetalle.classList.remove('cambia'); void lDetalle.offsetWidth; lDetalle.classList.add('cambia'); }
        llenarPanel(p);
      };
      filtrarLista = function () {
        var n = 0, primera = null;
        filas.forEach(function (a) {
          var p = datos[parseInt(a.dataset.i, 10)];
          var ok = coincide(p, filtroGuardado);
          a.parentNode.hidden = !ok; if (ok) { n++; if (!primera) { primera = a; } }
          // lo buscado se marca dentro del nombre
          var nom = p.titulo, en = busqueda ? norma(nom).indexOf(busqueda) : -1;
          a.textContent = '';
          if (en < 0) { a.textContent = nom; } else {
            var m = document.createElement('b'); m.textContent = nom.slice(en, en + busqueda.length);
            a.append(nom.slice(0, en), m, nom.slice(en + busqueda.length));
          }
        });
        if (vacia) { vacia.hidden = n > 0; }
        if (filaActiva && filaActiva.parentNode.hidden) { filaActiva.classList.remove('activa'); filaActiva = null; }
        if (!filaActiva && primera) { mostrarFila(primera); }
        else if (filaActiva) { var fa = filaActiva; filaActiva = null; fa.classList.remove('activa'); mostrarFila(fa); }   // la lista cambió: el emblema se vuelve a alinear con su fila
        if (!n) { lDetalle.classList.remove('visible'); lEmblema.classList.remove('visible'); }
      };
      filas.forEach(function (a) {
        oyente(a, 'pointerenter', function () { mostrarFila(a); });
        oyente(a, 'focus', function () { mostrarFila(a); });
      });
      // la foto grande de la derecha también lleva al proyecto: equivale a pulsar su fila (el router hace volar esta misma foto a la ficha)
      oyente(lFoto, 'click', function () { if (filaActiva) { filaActiva.click(); } });
      oyente(vistaLista.querySelector('[data-lista-filas]'), 'scroll', function () {
        lEmblema.classList.add('siguiendo'); alinearEmblema();            // sigue a la fila sin la animación de «top», para no ir rezagado
        clearTimeout(lEmblema._t); lEmblema._t = setTimeout(function () { lEmblema.classList.remove('siguiendo'); }, 160);
      }, { passive: true });
      var pintarVista = function () {
        btnVista.setAttribute('aria-pressed', enLista ? 'true' : 'false');
        campo.classList.toggle('en-lista', enLista);
      };
      var ponerLista = function (v, animado) {
        enLista = v; pintarVista();
        if (v) {
          vistaLista.hidden = false; filtrarLista();
          if (animado && !quieto) { vistaLista.classList.add('entrando'); void vistaLista.offsetWidth; vistaLista.classList.remove('entrando'); }
          ptr.dentro = false; if (focoActual) { focoActual.el.classList.remove('foco'); focoActual = null; }
        } else {
          vistaLista.hidden = true; pedirTick();
        }
      };
      oyente(btnVista, 'click', function () { ponerLista(!enLista, true); });
      // en la lista, cualquier rueda o tecla de desplazamiento mueve las filas aunque el cursor no esté sobre ellas
      var cajaFilas = vistaLista.querySelector('[data-lista-filas]');
      var libre = function (e) { return enLista && !bloqueado && !(cajon && cajon.classList.contains('abierto')) && !(e.target && e.target.closest && e.target.closest('.campo-cajon,input,textarea,select')); };
      oyente(document, 'wheel', function (e) {
        if (!libre(e) || cajaFilas.contains(e.target)) { return; }
        var k = e.deltaMode === 1 ? 16 : 1; e.preventDefault(); cajaFilas.scrollTop += (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * k;
      }, { passive: false });
      oyente(document, 'keydown', function (e) {
        if (!libre(e)) { return; }
        var h = cajaFilas.clientHeight, m = { ArrowDown: 80, ArrowUp: -80, PageDown: h * 0.9, PageUp: -h * 0.9, ' ': (e.shiftKey ? -h : h) * 0.9, Home: -1e9, End: 1e9 }[e.key];
        if (m === undefined || /^(BUTTON|A)$/.test((e.target || {}).tagName || '') && e.key === ' ') { return; }
        e.preventDefault(); cajaFilas.scrollBy({ top: m, behavior: Math.abs(m) > 1e6 ? 'auto' : 'smooth' });
      });
      if (leerVista()) {
        ponerLista(true, false);
        // de vuelta de una ficha: su fila queda activa y a la vista
        var filaVuelta = volverA ? filas.find(function (a) { var p = datos[parseInt(a.dataset.i, 10)]; return p && p.id === volverA && !a.parentNode.hidden; }) : null;
        if (filaVuelta) { filaVuelta.scrollIntoView({ block: 'center', behavior: 'instant' }); if (filaActiva) { filaActiva.classList.remove('activa'); } filaActiva = null; mostrarFila(filaVuelta); }
      } else { pintarVista(); }
    }

    oyente(window, 'resize', function () { medir(); aplicar(); pedirTick(); });

    limpiezas.push(function () { document.body.style.backgroundPosition = ''; document.body.style.transition = ''; parar(); if (raf) { cancelAnimationFrame(raf); } VTB.campo = null; });
    return function () {
      vistaGuardada = { ox: ox, oy: oy, escala: escala, v: esProyectos }; panelGuardado = panelId;
      if (!enLista) {                                          // dónde estaba cada pieza (su imagen), por si lo siguiente es el otro campo: las nuevas viajan desde ahí
        VTB.cajasCampo = {};
        tiles.forEach(function (t) { var r = t.img.getBoundingClientRect(); if (r.width && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight) { VTB.cajasCampo[datos[t.i].id] = r; } });
      }
      limpiezas.forEach(function (f) { f(); });
    };
  });
})();
