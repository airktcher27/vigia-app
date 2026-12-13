# Vigía

Vigila páginas por ti y te avisa al celular cuando **desaparece** un texto (p. ej. «agenda cerrada»), cuando **aparece** uno (p. ej. «inscripciones abiertas»), cuando **cambia** la página o cuando **baja un precio** (p. ej. los libros de tu carro de Buscalibre).

App: https://airktcher27.github.io/vigia-app/

## Cómo funciona

- **La app** (esta página) es donde agregas lo que quieres vigilar y ves el historial. Tiene los 5 estilos de tus apps (Sereno, Daylight, Panel, Gatitos y Tinta) en claro, oscuro y Negro.
- **El revisor** (`revisor/revisar.mjs`) lo corre GitHub Actions cada 5 minutos, gratis porque este repo es público. Descarga cada página, la compara con lo que había antes y, si pasó lo que esperas, te avisa por **ntfy**. GitHub a veces retrasa unos minutos las ejecuciones programadas.
- **Tus datos** van cifrados (AES-GCM, con la misma sincronización de tus otras apps) en el repo privado `vigia-datos`. La app y el revisor leen y escriben ahí.

Para no dar falsas alarmas:
- Antes de avisar que algo desapareció, vuelve a descargar la página unos segundos después para confirmarlo.
- Si la página responde con error o carga a medias (mucho más corta que de costumbre), no lo cuenta como un cambio.
- Si la página lleva media hora sin poder revisarse, te avisa de eso.

## Ponerlo a andar (una sola vez)

1. **Token**: crea en GitHub un token *fine-grained* con acceso a `vigia-datos` y `vigia-app`, y los permisos:
   - **Contents: Read and write**
   - **Actions: Read and write** (para el botón «Revisar ahora»)
2. **App**: abre la app, toca **Conectar**, pega el token y crea tu contraseña de cifrado. Usa una contraseña solo para Vigía.
3. **Secretos del revisor**: en `vigia-app` → Settings → Secrets and variables → Actions, crea:
   - `VIGIA_TOKEN`: el mismo token.
   - `VIGIA_CLAVE`: la contraseña de cifrado de Vigía.
4. **Avisos**: en la app, ve a Ajustes → Avisos al celular → **Generar mi tema**. Instala ntfy en el celular, suscríbete a ese tema y toca **Enviar aviso de prueba**.
5. Toca **Revisar ahora** para comprobar que el revisor funciona.

## Consejos

- **Lo que ves está dentro de una imagen** (como «Agenda cerrada» en el SAP de Humanas): elige **«En todo el código»** y busca el nombre del archivo de la imagen, por ejemplo `Terapia_cerrada`.
- **Varias opciones**: sepáralas con `|`. Por ejemplo, `convocatoria abierta | inscripciones abiertas` avisa si aparece cualquiera.
- **No importan mayúsculas ni tildes.**
- **Enlace ya lleno**: `…/vigia-app/#vigilar?url=…&texto=…&regla=desaparece&donde=codigo&nombre=…&urgente=1` abre el formulario ya lleno.

## Precios

- **Seguir un precio**: pega el enlace de un producto. Funciona con las tiendas que publican el precio en el formato estándar de schema.org (Buscalibre y la mayoría de tiendas), y con los supermercados VTEX (Jumbo, Olímpica, Carulla y Metro), que se leen por su catálogo público.
- **Importar de Buscalibre**: en Precios → «Importar de Buscalibre», arrastra el botón «Vigía · importar» a la barra de favoritos. Luego, con tu carro abierto, tócalo: trae los libros del carro y de «Guardado para más tarde», con sus precios y portadas. Cada vez que lo tocas también guarda los precios de ese momento.
- **Tiendas que bloquean a GitHub** (Buscalibre responde 403 a sus servidores): sus precios los revisa la **Estación** en tu PC (Ajustes → Vigía · precios): todos al encender el PC, luego cada ~2 horas mientras esté abierta, y cuando pulses **«Escanear precios»** (en Inicio de la Estación o en el menú de su icono junto al reloj). Te avisa por ntfy igual. Si otra tienda responde 403 al revisor, pasa sola a la Estación.
- **Cada cuánto se revisa**: cada producto, más o menos cada 2 horas. «Revisar ahora» en la pestaña Precios los revisa todos.
- **Cuándo avisa**:
  - Si un precio baja al menos 5 %.
  - Si llega a su precio más bajo desde que lo sigues.
  - Si un producto agotado vuelve a estar disponible.
  - Si llega a tu precio objetivo, con prioridad máxima.
  - Si bajan varios a la vez, todo va en un solo aviso.
- **Qué guarda**: solo cuando el precio cambia. Así no se llena de versiones el repo de datos.

## Mis apps

La pestaña **Mis apps** muestra si tus apps de GitHub Pages están en línea. El revisor también las mira en cada ronda:

- **Páginas**: cada 5 minutos abre cada app. Si no responde dos rondas seguidas (unos 10 minutos), te avisa «Se cayó …», y «Volvió …» cuando responde de nuevo.
- **GitHub Actions**: cada 30 minutos mira las Actions de cada repo. Te avisa si una falla, o si una programada (como la del Periódico) deja de correr a su hora.
  - **A su hora** se lee del horario (`cron`) de cada workflow, no de las corridas anteriores. Como GitHub a veces retrasa los horarios varias horas, da un margen de un cuarto del intervalo, entre 3 y 12 horas: un workflow diario avisa 6 h después de su hora y uno semanal, 12 h después.
  - Un horario recién puesto o cambiado no cuenta como atrasado hasta su primera hora después del cambio.
  - Si GitHub apagó el horario porque el repo lleva 60 días sin cambios, te lo dice aparte.
  - Si no puede leer el archivo del workflow, solo avisa con mucho margen (8 días si hay una sola corrida).
- **Cuáles**: Inicio, Finanzas, Semestre, Gym, Biblioteca, Notas, Vigía, Viaje, Paideia y Periódico. La lista se cambia en Ajustes → Mis apps.
- **Repos privados**: las Actions de los repos públicos se ven solas. Para ver las de los privados, crea en `vigia-app` el secreto opcional `VIGIA_MONITOR_TOKEN`: un token *fine-grained* con **Actions: Read-only** y **Contents: Read-only** sobre esos repos (Contents sirve para leer el horario de cada workflow). El mismo token del Semáforo sirve.
- El estado va cifrado en `vigia-datos` (registro `misapps/estado`). Inicio lo muestra en su tarjeta «Mis apps».

## Indicadores

La pestaña **Indicadores** guarda el historial del dólar, la gasolina y una canasta de productos, con gráficas:

- **Qué sigue**:
  - **Dólar (TRM)**: la oficial de la Superfinanciera, en datos.gov.co, con historia desde 2010.
  - **Euro y real**: cruzados con la TRM a partir de las tasas del BCE (Frankfurter).
  - **Gasolina corriente y GNV**: precio de referencia en Bogotá publicado por SICOM (Ministerio de Minas).
  - **Canasta**: diez productos de Jumbo y Olímpica. La lista está en `indicadores/canasta.json` y se cambia editando ese archivo (cada producto lleva su enlace de la tienda).
- **Cada cuánto**: la Action «Indicadores» corre 4 veces al día (8:23 p. m., 7:23 a. m., 12:23 p. m. y 5:23 p. m. de Bogotá). El botón **Actualizar ahora** la lanza al momento.
- **Dónde quedan los datos**: son públicos, así que van sin cifrar en la carpeta `indicadores/` de este repo y los sirve GitHub Pages. Solo se guardan los cambios, una línea por día.
- **Avisos** (Ajustes → Indicadores): si el dólar sube o baja de los valores que pongas, si se mueve 1,5 % o más en un día, si cambia la gasolina y, si lo activas, si baja 5 % o más algo de la canasta. Tus ajustes van cifrados en `vigia-datos`, y el revisor manda los avisos por ntfy.
- **Conversor**: pesos a dólares, euros y reales con la tasa del día.

## Avisos privados con tu propio ntfy

En ntfy.sh, cualquiera que adivine un tema puede leer lo que llega ahí. Con tu propio servidor de ntfy (el de mateostack) y un token, solo tú lees tus avisos. Todas tus apps ya aceptan **servidor** y **token** en *Ajustes → Avisos al celular*; mientras no los cambies, siguen usando ntfy.sh.

1. **En el servidor** (archivo `server.yml` de ntfy; si corre en Docker, antepón `docker exec -it ntfy` a cada comando):
   ```yaml
   base-url: "https://LA-DIRECCION-DE-TU-NTFY"
   auth-file: "/var/lib/ntfy/user.db"
   auth-default-access: "deny-all"
   cache-file: "/var/lib/ntfy/cache.db"   # hace falta para los avisos programados de Pulso
   behind-proxy: true                     # porque Caddy va delante
   ```
   Reinicia ntfy y crea dos usuarios: uno que solo lee (tu celular) y otro que solo escribe (tus apps):
   ```
   ntfy user add mateo
   ntfy access mateo '*' read-only
   ntfy user add apps
   ntfy access apps '*' write-only
   ntfy token add apps
   ```
   El último comando muestra un token que empieza por `tk_`. Es lo único que van a usar tus apps.
2. **En el celular**, app ntfy → *Ajustes → Administrar usuarios* → agrega tu servidor con el usuario `mateo` y su contraseña. Luego suscríbete a cada tema con **Usar otro servidor** y la dirección de tu ntfy.
3. **En cada app**, *Ajustes → Avisos al celular*: cambia el servidor por el tuyo, pega el token `tk_…` y toca **Enviar aviso de prueba**. Son: Vigía, Semestre, Notas, Viaje, Alacena, Pulso, Paideia y Periódico; en el PC, Semáforo (desde la 0.1.1).
4. Cuando todas lleguen bien, borra en el celular las suscripciones viejas de ntfy.sh.

Los canales cifrados (Umbral, la tarjeta «Tu PC» de Inicio y la lista compartida de Alacena) se quedan en ntfy.sh: ahí solo viaja texto ilegible. Si tu servidor se apaga, los avisos no llegan; Vigía, Semestre, Notas y Viaje vuelven a intentar en la siguiente revisión.

## Límites de esta versión

- Las páginas que cargan su contenido con JavaScript o que piden iniciar sesión todavía no se pueden leer.
- Algunas tiendas grandes (como Amazon) suelen bloquear las revisiones que vienen de servidores.

## Privacidad

El registro de cada ejecución de Actions es público, así que el revisor solo escribe cuántas páginas y apps revisó: nunca los enlaces ni lo que encontró. Los secretos solo los usa el revisor.

## Versiones

- **0.6.0**: estilo Sobrio y movimiento (base común de tus apps).
  - Ajustes → Estilo trae **Sobrio**; con Sobrio aparece la fila **Tono** (12 colores). Nueva fila **Movimiento**: Según el sistema, Completo, Suave o Apagado (vale para todas tus apps en este equipo).
  - Las tarjetas entran escalonadas al abrir, se levantan al pasar el cursor y los botones se hunden al tocarlos; las pestañas cambian con un deslizamiento; los diálogos y avisos entran y salen suaves; el estilo y el modo nuevos se extienden en círculo desde el botón; el estado «Sincronizado» dibuja un check.
  - Los valores de Indicadores y lo que suma tu carrito cuentan hasta su cifra la primera vez que los ves; en listas largas las filas aparecen al llegar a ellas, y sale un botón para volver arriba.

- **0.5.3**: cuándo revisó la Estación.
  - Si la Estación anota la hora de cada revisión, Precios dice «la Estación revisó Buscalibre hace …» y cada libro, «revisado hace …».

- **0.5.2**: libros sin precio a la vista.
  - Si la página de un libro de Buscalibre deja de mostrar el precio (casi siempre porque se agotó), ahora sale «Sin precio» en la lista y en el detalle, con la fecha. Antes se escondía y parecía que no se revisaba.
  - Arriba de Precios: cuántos están sin precio y cuándo fue el último cambio de Buscalibre.

- **0.5.1**: otro arreglo de los avisos de atraso de Mis apps.
  - Ya no avisa por error cuando a un workflow se le acaba de poner horario (como «Publicar web» de Paideia, que lo recibió el 12 de diciembre): espera a su primera hora.
  - Si GitHub no responde sobre las corridas por horario, no adivina un atraso.
- **0.5.0**: Indicadores.
  - Historial del dólar, euro, real, gasolina, GNV y una canasta de 10 productos, con gráficas y conversor.
  - Avisos por umbral del dólar, por movimientos fuertes y por cambios de la gasolina.
  - Precios lee también Jumbo, Olímpica, Carulla y Metro.

- **0.4.1**: arreglo de los avisos de atraso.
  - Ya no avisa por error que un workflow semanal (como «Novedades de la semana» de Paideia) está atrasado: lee su horario y da margen según cada cuánto corre.
  - Avisa aparte cuando GitHub apaga un horario por inactividad.

- **0.4.0**: Mis apps.
  - Avisa si se cae una de tus apps o si falla o se atrasa una de sus GitHub Actions.
  - Pestaña Mis apps y su sección en Ajustes.

- **0.3.0**:
  - Buscalibre pasa a la Estación del PC, porque bloquea a GitHub.
  - El favorito trae también los precios y las portadas del carro.
- **0.2.0**: seguimiento de precios.
  - Pestaña Precios, con gráfica, mínimo y máximo, y precio objetivo.
  - Importa el carro y los guardados de Buscalibre con un botón de favoritos.
  - Las bajadas de una misma ronda llegan en un solo aviso.
- **0.1.0**: primera versión.
  - Reglas: desaparece, aparece y cambia, buscando en el texto o en todo el código.
  - Revisor en GitHub Actions cada 5 minutos, con confirmación antes de avisar.
  - Avisos por ntfy, con prioridad máxima para los urgentes.
  - Historial y botón «Revisar ahora».
