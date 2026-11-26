# radar-data (repo PRIVADO)

Aquí viven tus datos de Radar: dibujos (`drawings/`), listas, layouts, ajustes, check-ins y las noticias.
La app los lee y escribe con tu token. Cada guardado es un commit: el historial es tu copia de seguridad.

## Noticias de la cartera

Sube a este repo estos dos archivos (respetando las carpetas):

- `.github/workflows/news.yml`
- `scripts/news.mjs`

La Action se ejecuta sola cada 3 horas y crea o actualiza `news.json`.
Para lanzarla a mano: pestaña **Actions** → **Noticias de mi cartera** → **Run workflow**.
