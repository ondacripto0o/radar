# Cómo poner Radar en internet y en tu móvil (guía para principiantes)

No hace falta saber programar. Son unos 20 minutos, una sola vez. Todo es gratis.

## Antes de empezar: qué es cada cosa

- **GitHub** (github.com): una web gratuita para guardar archivos en internet. La usamos para dos cosas.
- **Repo** (repositorio): simplemente **una carpeta en GitHub**. Vas a crear dos:
  - **`radar`** (pública): la app en sí. GitHub la convierte en una página web gratis.
  - **`radar-data`** (privada): tus dibujos, listas, check-ins y noticias. Solo tú la ves.
- **GitHub Pages**: el servicio gratuito de GitHub que convierte la carpeta `radar` en una web con dirección propia, por ejemplo `https://tu-usuario.github.io/radar/`.
- **Token**: una «llave» que le das a la app para que pueda guardar en tu carpeta privada `radar-data`. Solo abre esa carpeta y nada más de tu cuenta.
- **Commit**: cada vez que se guarda algo en GitHub. Los commits se acumulan como un historial, así que nunca se pierde una versión anterior.

---

## Paso 1 · Crear tu cuenta de GitHub (si no la tienes)

1. Entra en **github.com** → **Sign up**.
2. Pon tu email, una contraseña y un **nombre de usuario** (apúntalo: saldrá en la dirección de tu app).
3. Confirma el código que te llega por email.

## Paso 2 · Publicar la app (carpeta pública `radar`)

1. En GitHub, arriba a la derecha pulsa **+** → **New repository**.
2. En **Repository name** escribe `radar`.
3. Marca **Public**. No marques nada más. Pulsa **Create repository**.
4. En la página que aparece, pulsa el enlace azul **uploading an existing file** (subir un archivo existente).
5. En tu ordenador, abre la carpeta `Descargas\CLAUDE CODE\radar`. Selecciona **todo lo que hay dentro** (Ctrl + A) y **arrástralo** a la página de GitHub, a la zona que dice «Drag files here».
   - Hay que arrastrar lo que hay **dentro** de la carpeta, no la carpeta `radar` entera.
   - Espera a que termine de subir todo (verás la lista de archivos).
6. Abajo pulsa el botón verde **Commit changes**.
7. Al arrastrar, Windows se salta el archivo `.nojekyll` (por empezar con punto). Créalo a mano: **Add file → Create new file**, nombre `.nojekyll`, contenido vacío → **Commit changes**. Solo hace falta la primera vez.
7. Arriba, en las pestañas del repo, entra en **Settings** (Configuración) → en el menú de la izquierda, **Pages**.
8. En **Branch** elige **main**, al lado deja **/ (root)**, y pulsa **Save**.
9. Espera 1–2 minutos y recarga la página. Arriba saldrá: **«Your site is live at https://tu-usuario.github.io/radar/»**. ¡Esa es la dirección de tu app! Guárdala en favoritos.

## Paso 3 · Crear tu carpeta privada de datos (`radar-data`)

1. Otra vez **+** → **New repository**.
2. Nombre: `radar-data`. Marca **Private** (¡importante!) y marca **Add a README file**.
3. **Create repository**.

## Paso 4 · Crear el token (la llave)

1. Pulsa tu foto (arriba a la derecha) → **Settings**.
2. Baja del todo en el menú de la izquierda → **Developer settings**.
3. **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
4. **Token name**: `Radar`. **Expiration**: la más larga que te deje (apunta la fecha en tu calendario para renovarlo).
5. **Repository access**: elige **Only select repositories** y en la lista elige **radar-data**.
6. **Permissions** → **Repository permissions** (pulsa para desplegar):
   - **Contents** → **Read and write**
   - **Workflows** → **Read and write**
   - Lo demás, sin tocar.
7. Abajo, **Generate token**. Copia el código que empieza por `github_pat_…` y guárdalo en tu gestor de contraseñas o en una nota privada. **GitHub solo lo enseña una vez.**
8. No lo compartas con nadie ni lo pegues en ningún sitio más que en Radar.

## Paso 5 · Conectar la app en el ordenador

1. Abre tu app (`https://tu-usuario.github.io/radar/`).
2. Ve a **Ajustes** → **Copia y sincronización con GitHub**.
3. Escribe tu **usuario de GitHub**, deja `radar-data` como repo y pega el **token**.
4. Pulsa **Conectar y probar**. Arriba a la derecha debe salir **«Guardado ✓»**.

## Paso 6 · Activar las noticias

1. En la app, ve a **Noticias**.
2. Pulsa **Activar noticias**. Esto instala en `radar-data` un pequeño programa automático (una «GitHub Action») que busca noticias de tu cartera cada 3 horas. Es gratis.
3. Para no esperar a la primera tanda: en GitHub, abre `radar-data` → pestaña **Actions** → **Noticias de mi cartera** → **Run workflow** → **Run workflow**. En 1–2 minutos ya tienes noticias.

## Paso 7 · Instalar la app en el móvil

**Android (Chrome o Brave):**
1. Abre la dirección de tu app en el navegador del móvil.
2. Menú **⋮** → **Instalar app** (o **Añadir a pantalla de inicio**).
3. Ábrela desde el icono nuevo → **Ajustes** → pega tu usuario y el token → **Conectar y probar**.

**iPhone (Safari):**
1. Abre la dirección de tu app en **Safari**.
2. Botón **Compartir** (el cuadrado con la flecha) → **Añadir a pantalla de inicio** → **Añadir**.
3. Ábrela desde el icono → **Ajustes** → pega tu usuario y el token → **Conectar y probar**.

Listo: lo que dibujes en el móvil aparece en el ordenador y al revés.

---

## Cómo traer lo que ya tienes en la vista previa

Lo que has dibujado en la vista previa de Claude (la dirección `localhost`) está guardado en ese navegador, no en tu app publicada. Para pasarlo:

- **Opción fácil:** en la vista previa, ve a **Ajustes**, conecta el mismo token y espera a «Guardado ✓». Todo sube a `radar-data`, y tu app publicada lo baja sola.
- **Opción archivo:** en la vista previa, **Ajustes → Descargar copia (JSON)**. En tu app publicada, **Ajustes → Importar copia…**.
- Tus niveles lilas de las capturas también están en `Descargas\CLAUDE CODE\radar-niveles-importados.txt`. Puedes pegarlos en **Gestionar dibujos → Importar niveles**.

## Cuando haya una versión nueva de la app

Si Claude te hace mejoras, súbelas igual que en el Paso 2 (repo `radar` → **Add file → Upload files** → arrastra todo → **Commit changes**). Los archivos iguales se reemplazan. Tus datos no se tocan, porque están en `radar-data`.
En el móvil, cierra la app del todo y vuelve a abrirla para ver la versión nueva.

## Si algo falla

- **«Error al sincronizar»** (en rojo arriba): no se borra nada. Toca el aviso para ver el detalle en Ajustes. Lo normal es que el token haya caducado: crea otro (Paso 4) y pégalo.
- **No salen noticias**: comprueba que el token tiene el permiso **Workflows** y vuelve a pulsar **Activar noticias**.
- **Sin internet**: la app abre igual y te enseña las últimas velas guardadas. Tus cambios se guardan y se suben solos cuando vuelve la conexión.
