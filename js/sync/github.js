// Cliente mínimo de la API de GitHub para el repo privado de datos.
// Solo usa el token que pegas en Ajustes (se guarda en este navegador, nunca en el código).

const API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const b64encode = str => {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const b64decode = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), c => c.charCodeAt(0)));

export class GitHub {
  constructor({ owner, repo, token, branch = "main" }) {
    Object.assign(this, { owner, repo, token, branch });
  }

  async req(method, path, body) {
    let r;
    try {
      r = await fetch(`${API}/repos/${this.owner}/${this.repo}${path}`, {
        method,
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new GitHubError(0, "Sin conexión");
    }
    if (r.status === 204) return null;
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = r.status === 401 ? "Token no válido o caducado"
        : r.status === 403 ? (data?.message?.includes("rate limit") ? "Límite de peticiones de GitHub; reintento luego" : "El token no tiene permiso de escritura en este repo")
        : r.status === 404 ? "No encuentro el repo (¿nombre correcto y el token tiene acceso?)"
        : data?.message || `Error ${r.status}`;
      throw new GitHubError(r.status, msg);
    }
    return data;
  }

  repoInfo() { return this.req("GET", ""); }

  /** Todos los archivos del repo: { path: blobSha }. Repo vacío → {}. */
  async tree(ref = this.branch) {
    try {
      const t = await this.req("GET", `/git/trees/${encodeURIComponent(ref)}?recursive=1`);
      return Object.fromEntries(t.tree.filter(x => x.type === "blob").map(x => [x.path, x.sha]));
    } catch (e) {
      if (e.status === 409 || e.status === 404) return {}; // repo vacío o rama aún sin crear
      throw e;
    }
  }

  async blobJson(sha) {
    const b = await this.req("GET", `/git/blobs/${sha}`);
    return JSON.parse(b64decode(b.content));
  }

  /** Crea o actualiza un archivo (un commit). sha = versión que conocemos (para no pisar otra). */
  async putJson(path, value, sha, message) {
    const body = { message, content: b64encode(JSON.stringify(value, null, 1) + "\n"), branch: this.branch };
    if (sha) body.sha = sha;
    const r = await this.req("PUT", `/contents/${path.split("/").map(encodeURIComponent).join("/")}`, body);
    return r.content.sha;
  }

  /** Crea o actualiza un archivo de texto (p. ej. la GitHub Action de noticias). */
  async putText(path, text, sha, message) {
    const body = { message, content: b64encode(text), branch: this.branch };
    if (sha) body.sha = sha;
    const r = await this.req("PUT", `/contents/${path.split("/").map(encodeURIComponent).join("/")}`, body);
    return r.content.sha;
  }

  /** Últimos commits (historial de versiones). */
  commits(perPage = 30, page = 1) {
    return this.req("GET", `/commits?sha=${encodeURIComponent(this.branch)}&per_page=${perPage}&page=${page}`);
  }
}
