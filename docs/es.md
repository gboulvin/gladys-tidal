# Tidal

Explore su biblioteca TIDAL y reprodúzcala desde Gladys.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Tidal** y haga clic en **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Configuración

1. Cree una aplicación en el [portal de desarrolladores de TIDAL](https://developer.tidal.com) y copie su ID y su secreto de cliente.
2. En los ajustes de la aplicación, añada la URI de redirección que Gladys muestra bajo el botón **Conectar** de la integración (por defecto `https://my.gladysassistant.com/redirect/oauth`) y autorice los permisos `user.read`, `collection.read`, `playlists.read` y `search.read`.
3. Abra la pestaña **Configuración** de la integración, rellene **ID de cliente**, **Secreto de cliente** y su **Código de país** (dos letras, el catálogo depende de él) y guarde.
4. Haga clic en **Conectar** junto a **Cuenta TIDAL**: se abre el inicio de sesión de TIDAL, autorice el acceso y TIDAL le devuelve a Gladys. El estado pasa a conectado.

Si el inicio de sesión falla, los registros de la integración indican el motivo devuelto por TIDAL (casi siempre una URI de redirección distinta de la declarada en la aplicación).

Tres botones ayudan: **Probar la conexión con TIDAL**, **Probar el flujo de TIDAL** (pide a TIDAL el flujo de una pista y escribe su respuesta en los registros: indica si algún día los altavoces podrían reproducir TIDAL) y **Desvincular la cuenta TIDAL**. Los tokens se guardan solo en el volumen de datos privado de la integración.

## Uso

El reproductor **Tidal** aparece entre los dispositivos descubiertos. Añádalo y abra su panel de música: explore **Mis listas**, **Álbumes favoritos** y **Canciones favoritas**, busque en el catálogo, reproduzca, ponga en cola («reproducir a continuación» / «añadir a la cola») y salte pistas.

**Límites:** TIDAL no ofrece una API pública para enviar audio a un altavoz y el contenedor no tiene salida de sonido. El reproductor gestiona la cola y el reloj de reproducción (la siguiente pista empieza al terminar la actual) y los muestra en Gladys, pero no produce sonido por sí mismo. Tampoco sigue lo que suena en las aplicaciones de TIDAL (móvil, escritorio, reproductor web): TIDAL no da acceso a esa reproducción a las aplicaciones de terceros. Inicie las pistas desde el panel de música del reproductor en Gladys.

## Escenas y paneles

- **Disparadores:** _Pista iniciada_ (variables: título, artista, álbum) y _Cola terminada_.
- **Acciones:** _Reproducir una búsqueda de TIDAL_ (salidas: resultado encontrado, título reproducido), _Pausar el reproductor_, _Reanudar la reproducción_, _Pista siguiente_, _Detener y vaciar la cola_.
- **Widget:** _Tidal en reproducción_ muestra la pista actual, el estado del reproductor, el vínculo de la cuenta, la cola y los botones de pausa/reanudar y siguiente.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad de Gladys](https://community.gladysassistant.com) o abra una incidencia en el [repositorio de GitHub](https://github.com/gboulvin/gladys-tidal/issues).
