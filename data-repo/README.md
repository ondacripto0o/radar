# radar-data (repo PRIVADO)

Aquí viven tus datos de Radar: dibujos (`drawings/`), listas, layouts, ajustes, check-ins y las noticias.
La app los lee y escribe con tu token. Cada guardado es un commit: el historial es tu copia de seguridad.

## Noticias de la cartera

Lo más fácil: en la app, **Noticias → Activar noticias** (los instala sola).

A mano: crea en `radar-data` estos dos archivos con el contenido de los de esta carpeta:

- `.github/workflows/news.yml` ← contenido de `workflows/news.yml` (en `radar-data` sí tiene que ir dentro de `.github/workflows/`)
- `scripts/news.mjs`

La Action se ejecuta sola cada 3 horas y crea o actualiza `news.json`.
Para lanzarla a mano: pestaña **Actions** → **Noticias de mi cartera** → **Run workflow**.
