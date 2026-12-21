# Spanish (Mexico) store listing

The Spanish copy for both stores, to go next to the English in `app-store.md` and `google-play.md`.
It follows the same rules as the English (privacy and awareness framing, no trademarks of others,
no prices in the name or subtitle, no absolute claims) and the same limits. Counts were measured
with a script (keywords in UTF-8 bytes, because Apple counts bytes); re-check them if you edit
the copy. The wording matches the app's Spanish: tú, "Ruta privada" for the Privacy route, "lector
de placas" for a plate reader.

**Which locale to add.** App Store Connect: add **Spanish (Mexico)** under the app's localizations;
the US storefront shows it to people whose phone is in Spanish. Play Console: add **Spanish
(Latin America) – es-419** (or **Spanish (United States) – es-US**) and paste the Google Play
fields. English (United States) stays the default in both.

**Check before submitting.** Everything the English listing says about the build applies here too
(see the notes at the top of `app-store.md` and `google-play.md`). In addition, the Spanish claim
"Guía por voz en español" is true only once a build with Spanish voice guidance is shipped and the
relay has been deployed with the language change (`workers/relay/README.md`, "Languages").
Siri phrases and the widget gallery text are still English until the native strings are translated
(`docs/shortcuts-and-widgets.md`, "Native strings to translate"); this copy does not promise
Spanish Siri phrases.

## App Store (Spanish, Mexico)

| Field    | Value                      | Limit / count |
| -------- | -------------------------- | ------------- |
| Name     | `Sightroute`               | 10 / 30       |
| Subtitle | `Alertas y Rutas privadas` | 24 / 30       |

### Promotional text

```text
Ve lectores de placas y cámaras de velocidad y de semáforo en tu camino, recibe un aviso tranquilo y planifica Rutas privadas. Sin cuenta, sin anuncios, sin rastreo.
```

Count: 165 / 170.

### Keywords

```text
alpr,lector de placas,placas,cámara de velocidad,semáforo,privacidad,navegación,gps,ruta,mapa
```

Count: 96 / 100 bytes. Same rules as the English keywords: commas with no spaces, no
app or company names, no "policía", "multa" or "radar" (they would misdescribe the app).

### Description

```text
Sightroute es un mapa tranquilo y moderno para quienes conducen a diario: muestra dónde hay cámaras, te avisa al acercarte a ellas y puede planificar rutas que cuidan más la privacidad de tus viajes.

SABE QUÉ HAY EN TU RUTA
• Ve los lectores automáticos de placas (ALPR), las cámaras de velocidad y las cámaras de semáforo en rojo en un mapa claro, en modo claro u oscuro.
• Toca una cámara para ver su tipo, hacia dónde mira, quién la opera cuando OpenStreetMap lo indica y de dónde viene la información.
• Una pequeña insignia muestra cuántas cámaras mapeadas hay a menos de una milla.

UN AVISO, NO UNA DISTRACCIÓN
• Un tono corto, una frase hablada como "Cámara de placas adelante, a 500 pies" y una vibración suave cuando te acercas a una cámara.
• Los avisos funcionan con o sin ruta. Toca Conducir y listo.
• Los avisos toman en cuenta hacia dónde mira la cámara, así que las que apuntan a otra vía no te molestan.
• Elige la distancia del aviso y de qué tipos de cámaras quieres que te avise. Lo que muestra el mapa es un ajuste aparte.

RUTAS PRIVADAS
• Activa la Ruta privada para planificar una ruta con la menor cantidad posible de cámaras lectoras de placas, con un desvío razonable.
• Las tarjetas de ruta comparan tus opciones lado a lado, por ejemplo 24 min con 6 cámaras, o 29 min sin ninguna.
• Si en un viaje no se puede evitar una cámara, Sightroute te lo dice con claridad.

NAVEGACIÓN PASO A PASO
• Guía por voz en español, un aviso claro del próximo giro, hora de llegada y distancia restante.
• Recálculo automático si te sales de la ruta, conservando tu elección de Ruta privada.
• En un viaje que inicias, la guía y los avisos siguen con la pantalla apagada o con otra app al frente.

HECHO PARA PLEGABLES
• Se adapta al iPhone Duo: el mapa con un panel lateral cuando está abierto, y el mapa sobre la guía cuando está medio plegado, donde el sistema lo permite.
• Nada que necesites tocar queda sobre el pliegue.

PRIVADO POR DISEÑO
• Sin cuenta. Sin anuncios. Sin analíticas. No se vende nada.
• Los avisos de cámaras se calculan en tu iPhone. Tu ubicación no se envía a ningún lado para ellos.
• Solo salen de tu teléfono los puntos de la ruta que pides, el texto que buscas, tu ubicación redondeada a unos 1 km para los lugares cercanos y, para la señal de límite de velocidad cuando conduces sin ruta, tus últimas posiciones. Pasan por nuestro relé, que no guarda registros, y de ahí al servicio de rutas. Nunca las vendemos ni usamos para otra cosa, y no guardamos nada que las ligue a ti: una búsqueda idéntica puede responderse desde una caché compartida durante una hora como máximo.
• Los favoritos, las búsquedas recientes y los ajustes se quedan en tu teléfono, y puedes borrarlos en Ajustes.
• El acceso a la ubicación es solo "Al usar la app". Sightroute nunca pide "Siempre".

DATOS ABIERTOS, CÓDIGO ABIERTO
• Las ubicaciones de las cámaras vienen de OpenStreetMap, el mapa libre que cualquiera puede editar, y se actualizan cada noche. ¿Viste una cámara que falta? Agrégala a OpenStreetMap y todos se benefician.
• Datos del mapa © OpenStreetMap contributors. Mapas de OpenFreeMap.
• El código de Sightroute es abierto, bajo la licencia Apache 2.0.

Sightroute es gratis, sin compras dentro de la app y sin trucos. Por ahora solo en Estados Unidos.

Los datos de cámaras los mapea la comunidad y pueden estar incompletos o desactualizados. Respeta siempre las leyes de tránsito y mantén la vista en el camino.
```

Count: 3,335 / 4,000 characters.

### What's New (first release in Spanish)

```text
Primera versión en español. Ve las cámaras en el mapa, recibe avisos al acercarte y planifica Rutas privadas.
```

## Google Play (Spanish, es-419)

| Field    | Value                            | Count   |
| -------- | -------------------------------- | ------- |
| App name | `Sightroute: Navegación privada` | 30 / 30 |

### Short description

```text
Ve cámaras de placas, velocidad y semáforo. Rutas privadas. Sin rastreo.
```

Count: 72 / 80.

### Full description

```text
Sightroute es un mapa tranquilo y moderno para quienes conducen a diario. Muestra dónde hay cámaras, te avisa al acercarte a ellas y puede planificar rutas que cuidan más la privacidad de tus viajes.

SABE QUÉ HAY EN TU RUTA
• Ve los lectores automáticos de placas (ALPR), las cámaras de velocidad y las cámaras de semáforo en rojo en un mapa claro u oscuro.
• Toca una cámara para ver su tipo, hacia dónde mira, quién la opera cuando OpenStreetMap lo indica y de dónde viene la información.
• Una pequeña insignia muestra cuántas cámaras mapeadas hay a menos de una milla.

UN AVISO, NO UNA DISTRACCIÓN
• Un tono corto, una frase hablada como "Cámara de placas adelante, a 500 pies" y una vibración suave cuando te acercas a una cámara.
• Los avisos funcionan con o sin ruta. Toca Conducir y listo.
• Los avisos toman en cuenta hacia dónde mira la cámara, así que las que apuntan a otra vía no te molestan.
• Elige la distancia del aviso y de qué tipos de cámaras quieres que te avise. Lo que muestra el mapa es un ajuste aparte.

RUTAS PRIVADAS
• Activa la Ruta privada para planificar una ruta con la menor cantidad posible de cámaras lectoras de placas, con un desvío razonable.
• Las tarjetas de ruta comparan tus opciones lado a lado, por ejemplo 24 min con 6 cámaras, o 29 min sin ninguna.
• Si en un viaje no se puede evitar una cámara, Sightroute te lo dice con claridad.

NAVEGACIÓN PASO A PASO
• Guía por voz en español, un aviso claro del próximo giro, hora de llegada y distancia restante.
• Recálculo automático si te sales de la ruta, conservando tu elección de Ruta privada.
• En un viaje que inicias, la guía y los avisos siguen con la pantalla apagada o con otra app al frente.

HECHO PARA PLEGABLES
• Se adapta a los plegables: el mapa con un panel lateral cuando está desplegado, y el mapa sobre la guía en postura de mesa.
• Nada que necesites tocar queda sobre el pliegue.

PRIVADO POR DISEÑO
• Sin cuenta. Sin anuncios. Sin analíticas. No se vende nada.
• Los avisos de cámaras se calculan en tu teléfono. Tu ubicación no se envía a ningún lado para ellos.
• Solo salen de tu teléfono los puntos de la ruta que pides, el texto que buscas, tu ubicación redondeada a unos 1 km para los lugares cercanos y, para la señal de límite de velocidad cuando conduces sin ruta, tus últimas posiciones. Pasan por nuestro relé, que no guarda registros, y de ahí al servicio de rutas. Nunca las vendemos ni usamos para otra cosa, y no guardamos nada que las ligue a ti: una búsqueda idéntica puede responderse desde una caché compartida durante una hora como máximo.
• Los favoritos, las búsquedas recientes y los ajustes se quedan en tu teléfono, y puedes borrarlos en Ajustes.
• El acceso a la ubicación es solo "Mientras la app está en uso". Sightroute nunca pide "Todo el tiempo".

DATOS ABIERTOS, CÓDIGO ABIERTO
• Las ubicaciones de las cámaras vienen de OpenStreetMap, el mapa libre que cualquiera puede editar, y se actualizan cada noche. ¿Viste una cámara que falta? Agrégala a OpenStreetMap y todos se benefician.
• Datos del mapa © OpenStreetMap contributors. Mapas de OpenFreeMap.
• El código de Sightroute es abierto, bajo la licencia Apache 2.0.

Sightroute es gratis, sin compras dentro de la app y sin trucos. Por ahora solo en Estados Unidos.

Los datos de cámaras los mapea la comunidad y pueden estar incompletos o desactualizados. Respeta siempre las leyes de tránsito y mantén la vista en el camino.
```

Count: 3,311 / 4,000.

## Screenshots

Use the same shot list as the English (`screenshots.md`), captured with the phone's language set to
Spanish and the app's Language setting on System, so the in-app text is Spanish. Spanish strings
run longer than English: look at the route cards, the trip bar and the settings rows for wrapped
or clipped text before uploading.
