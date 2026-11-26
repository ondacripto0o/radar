// Repo de GitHub simulado en memoria (solo para pruebas en el navegador).
(() => {
  const realFetch = window.__realFetch || window.fetch;
  window.__realFetch = realFetch;
  const repo = window.__mockRepo = { files: {}, commits: [], blobs: {}, n: 0, puts: 0, conflictOnce: null };
  const sha = s => "b" + (++repo.n).toString(16).padStart(6, "0");
  const snapshotTree = () => ({ ...Object.fromEntries(Object.entries(repo.files).map(([p, f]) => [p, f.sha])) });
  window.__mockWrite = (path, obj, msg = "otro dispositivo") => {
    const content = JSON.stringify(obj); const s = sha(); repo.blobs[s] = content;
    repo.files[path] = { sha: s }; repo.commits.unshift({ sha: "c" + repo.n, tree: snapshotTree(), message: msg, date: new Date().toISOString() });
  };
  window.__mockRead = path => JSON.parse(repo.blobs[repo.files[path].sha]);
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)));
  window.fetch = async (url, opts = {}) => {
    url = String(url);
    if (!url.startsWith("https://api.github.com/repos/yo/radar-data")) return realFetch(url, opts);
    const path = url.slice("https://api.github.com/repos/yo/radar-data".length);
    const m = opts.method || "GET";
    if (path === "" ) return json({ private: true, default_branch: "main", full_name: "yo/radar-data", permissions: { push: true } });
    let r;
    if ((r = path.match(/^\/git\/trees\/([^?]+)/))) {
      const ref = decodeURIComponent(r[1]);
      const tree = ref === "main" ? snapshotTree() : repo.commits.find(c => c.sha === ref)?.tree;
      if (!tree) return json({ message: "Not Found" }, 404);
      return json({ tree: Object.entries(tree).map(([p, s]) => ({ path: p, sha: s, type: "blob" })) });
    }
    if ((r = path.match(/^\/git\/blobs\/(.+)$/))) return json({ content: b64(repo.blobs[r[1]]) });
    if ((r = path.match(/^\/contents\/(.+)$/)) && m === "PUT") {
      const p = r[1].split("/").map(decodeURIComponent).join("/");
      const body = JSON.parse(opts.body);
      const cur = repo.files[p];
      if (repo.conflictOnce === p) { repo.conflictOnce = null; window.__mockWrite(p, { ...JSON.parse(repo.blobs[cur.sha]) }, "carrera"); return json({ message: "conflict" }, 409); }
      if ((cur && body.sha !== cur.sha) || (!cur && body.sha)) return json({ message: "sha does not match" }, 409);
      const content = unb64(body.content);
      const s = sha(); repo.blobs[s] = content; repo.files[p] = { sha: s }; repo.puts++;
      repo.commits.unshift({ sha: "c" + repo.n, tree: snapshotTree(), message: body.message, date: new Date().toISOString() });
      return json({ content: { sha: s } });
    }
    if (path.startsWith("/commits")) return json(repo.commits.map(c => ({ sha: c.sha, commit: { message: c.message, author: { date: c.date } } })));
    return json({ message: "Not Found" }, 404);
  };
  return "mock listo";
})();
